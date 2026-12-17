#!/usr/bin/env tsx
/**
 * Cardmarket queue worker.
 *
 * Takes orders that an admin sent to the Cardmarket queue, fills the Cardmarket cart for one
 * order at a time in a real Chrome (attached over remote debugging) and reports the outcome
 * back to Pullforge. It never checks out — paying stays a manual step.
 *
 *   Server:  pm2 start ecosystem.cardmarket-worker.config.cjs   (Chrome runs under systemd, see deploy/cardmarket)
 *   PC:      npm run cardmarket:worker                           (starts the agent Chrome itself)
 *
 * Needs FULFILLMENT_SCRIPT_KEY (same value as the app) and, on a PC, PULLFORGE_URL.
 * Optional: CARDMARKET_BROWSER_USERNAME / CARDMARKET_BROWSER_PASSWORD for automatic sign-in.
 *
 * What it will not do: click or work around Cardmarket's security check, and touch the browser
 * while a filled cart is waiting to be paid (someone may be checking out in that window).
 */
import dotenv from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { hostname } from 'os';
import { resolve } from 'path';

dotenv.config({ path: resolve(process.cwd(), '.env.local') });
dotenv.config();

import { loadCardmarketBrowserConfigFromEnv } from '../src/lib/cardmarket-browser/config';
import {
  CardmarketBrowserFulfillment,
  CardmarketLoginRequiredError,
} from '../src/lib/cardmarket-browser/fulfillment';
import { CardmarketBrowserUnavailableError } from '../src/lib/cardmarket-browser/browser-session';
import { CardmarketBotCheckError } from '../src/lib/cardmarket-browser/bot-guard';
import {
  preparePullforgeOrderInCardmarket,
  type PullforgeOrderShipment,
} from '../src/lib/cardmarket-browser/prepare-pullforge-order';
import { ensureCdpChrome } from './cardmarket-ensure-cdp';
import { assertSingleCardmarketGameForLines } from '../src/lib/cardmarket-browser/cardmarket-game';
import {
  cartIsConfirmedEmpty,
  copiesStillNeeded,
  shouldMarkCartReady,
} from '../src/lib/cardmarket-queue-state';

const BASE = (process.env.PULLFORGE_URL?.trim() || 'https://pack-attack.de').replace(/\/$/, '');
const KEY = process.env.FULFILLMENT_SCRIPT_KEY?.trim().replace(/\r/g, '') ?? '';
const HOST = process.env.CARDMARKET_WORKER_NAME?.trim() || hostname();

const POLL_MS = intEnv('CARDMARKET_WORKER_POLL_MS', 3_000);
/** While everything is fine: reload Cardmarket this often to notice a lost login early. */
const JOB_TIMEOUT_MS = intEnv('CARDMARKET_WORKER_JOB_TIMEOUT_MS', 8 * 60_000);
/** While waiting for a person: open Cardmarket in an empty browser at most this often. */
const BLANK_NAVIGATE_MS = 2 * 60_000;
/** On a PC the worker opens the agent Chrome itself; on the server systemd owns Chrome. */
const START_CHROME =
  process.platform === 'win32' && process.env.CARDMARKET_WORKER_START_CHROME !== 'false';
const EXIT_ON_NEW_BUILD = process.env.CARDMARKET_WORKER_EXIT_ON_NEW_BUILD === 'true';
const BUILD_ID_FILE = resolve(process.cwd(), '.next', 'BUILD_ID');

type WorkerState = 'idle' | 'needs_login' | 'bot_check' | 'no_browser';
type Session = { state: WorkerState; username: string | null; message: string | null };

type Job = { orderId: string; claimedAt: string; shipment: PullforgeOrderShipment };
type CartBlocker = {
  orderId: string;
  game?: string;
  shipping?: { name: string; street: string; city: string; zip: string; country: string };
  items?: PullforgeOrderShipment['items'];
  /** Cardmarket already refused more copies of this card. Do not click add again. */
  copyLimit?: boolean;
};
type PollResponse = { job: Job | null; queued: number; blockedBy: CartBlocker | null };

// The worker's Chrome keeps its own profile; never overwrite its cookies from a saved file.
const config = { ...loadCardmarketBrowserConfigFromEnv(), applyStoredSession: false };

let session: Session | null = null;
/** One Chrome connection for the life of the process. Connecting and dropping it every poll was breaking the cart. */
let sharedBrowser: CardmarketBrowserFulfillment | null = null;
let lastBlankNavigateAt = 0;
let cartBlockedBy: string | null = null;
/** How often to look at a cart that is waiting to be paid. Often enough to notice it was emptied. */
const CART_WATCH_MS = 20_000;
/** Last time that cart was read. A payment page is left alone between looks. */
let lastCartWatchAt = 0;
/** The cart still has someone else's cards, so a claim was put back. */
let cartOccupied = false;
/** Next time an address save may be tried. A failure waits, instead of giving up or looping every look. */
let addressRetryAt = 0;
/** Back off after a short cart could not be filled, so a sold-out seller is not clicked every poll. */
let topUpRetryAt = 0;
/** One automatic sign-in attempt per logged-out episode (repeated failures can lock an account). */
let autoLoginTried = false;
let currentJob: { job: Job; fulfillment: CardmarketBrowserFulfillment } | null = null;
let stopping = false;
const startBuildId = readBuildId();

function intEnv(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function log(message: string): void {
  console.log(`${new Date().toISOString()} [cardmarket-worker] ${message}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function browserSession(): CardmarketBrowserFulfillment {
  if (!sharedBrowser) sharedBrowser = new CardmarketBrowserFulfillment(config);
  return sharedBrowser;
}

async function dropBrowser(): Promise<void> {
  const current = sharedBrowser;
  sharedBrowser = null;
  if (current) await current.close().catch(() => undefined);
}

function readBuildId(): string | null {
  try {
    return existsSync(BUILD_ID_FILE) ? readFileSync(BUILD_ID_FILE, 'utf8').trim() : null;
  } catch {
    return null;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}/api/internal/cardmarket/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-fulfillment-key': KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Pullforge ${path} answered ${res.status} ${detail.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

async function heartbeat(claim: boolean): Promise<PollResponse> {
  const s = session ?? { state: 'no_browser' as const, username: null, message: 'Starting…' };
  const res = await post<PollResponse>('poll', {
    state: s.state,
    username: s.username,
    message: s.message,
    host: HOST,
    claim,
  });
  cartBlockedBy = res.blockedBy?.orderId ?? null;
  return res;
}

const SESSION_MESSAGES: Record<Exclude<WorkerState, 'idle'>, string> = {
  needs_login: 'Not logged in to Cardmarket. Open the remote view and sign in.',
  bot_check:
    'Cardmarket shows its security check. Open the remote view and pass it by hand — the worker does not click it.',
  no_browser: 'The Cardmarket Chrome is not reachable.',
};

/**
 * Look at the Cardmarket browser without dropping the connection.
 * Loading the homepage over an open cart is what trips the security check, so this only
 * navigates when the window is blank. A payment page and a security check are left alone.
 */
async function inspectSession(mode: 'readonly' | 'blank'): Promise<Session> {
  const fulfillment = browserSession();
  try {
    let navigate = false;
    const url = await fulfillment.currentUrl({ readOnly: true });
    const emptyBrowser = /^(about:|chrome:|edge:)/i.test(url) || url === '';
    if (!emptyBrowser && !/cardmarket\.com/i.test(url)) {
      return (
        session ?? {
          state: 'needs_login',
          username: null,
          message: `The browser is on ${safeHost(url)}, not on Cardmarket.`,
        }
      );
    }
    if (mode === 'blank' && emptyBrowser && Date.now() - lastBlankNavigateAt > BLANK_NAVIGATE_MS) {
      navigate = true;
      lastBlankNavigateAt = Date.now();
    }

    const result = await fulfillment.checkSession({ navigate, readOnly: !navigate });
    if (result.state === 'ok') {
      return { state: 'idle', username: result.username, message: null };
    }
    return { state: result.state, username: null, message: SESSION_MESSAGES[result.state] };
  } catch (error) {
    await dropBrowser();
    if (error instanceof CardmarketBrowserUnavailableError) {
      return { state: 'no_browser', username: null, message: error.message };
    }
    return {
      state: 'no_browser',
      username: null,
      message: `Could not check the Cardmarket browser: ${errorMessage(error).slice(0, 300)}`,
    };
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host || 'another page';
  } catch {
    return 'another page';
  }
}

function hasLoginCredentials(): boolean {
  return Boolean(
    process.env.CARDMARKET_BROWSER_USERNAME?.trim() && process.env.CARDMARKET_BROWSER_PASSWORD?.trim()
  );
}

/** Sign in with the account from the environment (once per logged-out episode). */
async function tryAutoLogin(): Promise<Session> {
  log('Not logged in — signing in with the configured Cardmarket account.');
  const fulfillment = browserSession();
  try {
    const ok = await fulfillment.loginWithEnvCredentials();
    if (!ok) {
      return {
        state: 'needs_login',
        username: null,
        message:
          'Automatic sign-in with the configured Cardmarket account did not work (wrong password, extra verification, or the login form changed). Sign in by hand in the remote view.',
      };
    }
    const result = await fulfillment.checkSession({ navigate: false });
    if (result.state === 'ok') {
      log(`Signed in as ${result.username ?? '(unknown user)'}.`);
      return { state: 'idle', username: result.username, message: null };
    }
    return { state: result.state, username: null, message: SESSION_MESSAGES[result.state] };
  } catch (error) {
    if (error instanceof CardmarketBotCheckError) {
      return { state: 'bot_check', username: null, message: SESSION_MESSAGES.bot_check };
    }
    if (error instanceof CardmarketBrowserUnavailableError) {
      return { state: 'no_browser', username: null, message: error.message };
    }
    return {
      state: 'needs_login',
      username: null,
      message: `Automatic sign-in failed: ${errorMessage(error).slice(0, 300)}`,
    };
  }
}

class JobTimeoutError extends Error {}

async function reportResult(body: Record<string, unknown>): Promise<void> {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await post('result', body);
      return;
    } catch (error) {
      log(`Could not report the result (attempt ${attempt}/5): ${errorMessage(error)}`);
      await sleep(attempt * 3000);
    }
  }
  // Pullforge marks the claim as failed by itself after 20 minutes without a report.
}

async function runJob(job: Job): Promise<void> {
  const items = job.shipment.items.length;
  log(`Order ${job.orderId}: filling the cart (${items} item${items === 1 ? '' : 's'}).`);
  const startedAt = Date.now();
  const fulfillment = browserSession();
  currentJob = { job, fulfillment };
  let timer: NodeJS.Timeout | undefined;
  let timedOut = false;
  const ref = { orderId: job.orderId, claimedAt: job.claimedAt };
  // Keep reporting while the job runs, otherwise the admin page would show the worker as offline.
  const alive = setInterval(() => {
    void post('poll', {
      state: 'working',
      username: session?.username ?? null,
      message: `Filling the cart for order ${job.orderId}`,
      host: HOST,
      claim: false,
    }).catch(() => undefined);
  }, POLL_MS);

  try {
    const result = await Promise.race([
      preparePullforgeOrderInCardmarket(fulfillment, job.shipment, { interactiveLogin: false }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new JobTimeoutError()), JOB_TIMEOUT_MS);
      }),
    ]);
    await reportResult({ ...ref, success: true, result });
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    const shown = result.cart.itemCount;
    log(
      typeof shown === 'number' && shown < items
        ? `Order ${job.orderId}: cart has ${shown} of ${items} cards. Not done.`
        : result.addressOnCart
          ? `Order ${job.orderId}: cart ready in ${seconds}s (${shown} of ${items} item(s), ${result.cart.totalLabel ?? 'total unknown'})` +
            (result.warnings.length ? ` — ${result.warnings.length} warning(s)` : '')
          : `Order ${job.orderId}: all ${items} cards are in the cart but the address is not on the order. Holding the queue.`
    );
  } catch (error) {
    if (stopping) return; // the shutdown handler already put the order back
    const waitForPerson =
      error instanceof CardmarketBotCheckError ||
      error instanceof CardmarketLoginRequiredError ||
      error instanceof CardmarketBrowserUnavailableError;

    if (waitForPerson) {
      const state: WorkerState =
        error instanceof CardmarketBotCheckError
          ? 'bot_check'
          : error instanceof CardmarketLoginRequiredError
            ? 'needs_login'
            : 'no_browser';
      session = { state, username: null, message: SESSION_MESSAGES[state] };
      // The order is fine. A login or a security check must not take it out of the queue.
      await reportResult({ ...ref, success: false, requeue: true });
      log(`Order ${job.orderId}: paused (${state}); stays in the queue.`);
    } else {
      if (error instanceof JobTimeoutError) timedOut = true;
      const message =
        error instanceof JobTimeoutError
          ? `Filling the cart took longer than ${Math.round(JOB_TIMEOUT_MS / 60_000)} minutes and was stopped. ` +
            'Any cards already in the cart were left there. The cart is not emptied.'
          : errorMessage(error);
      const held = await holdCartIfItHasItems(fulfillment, job, message);
      if (!held) {
        await reportResult({ ...ref, success: false, error: message });
        log(`Order ${job.orderId}: failed — ${message}`);
      }
    }
  } finally {
    clearInterval(alive);
    if (timer) clearTimeout(timer);
    if (timedOut) {
      await fulfillment.abort().catch(() => undefined);
      sharedBrowser = null;
    }
    currentJob = null;
  }
}

/**
 * A failed fill that already put cards in the cart has to own that cart.
 * Otherwise the next order waits forever on cards no order is watching.
 */
async function holdCartIfItHasItems(
  fulfillment: CardmarketBrowserFulfillment,
  job: Job,
  reason: string
): Promise<boolean> {
  try {
    const cart = await fulfillment.getCartSummary(gameForJob(job));
    if (!shouldMarkCartReady(cart.itemCount, false)) return false;
    await reportResult({
      orderId: job.orderId,
      claimedAt: job.claimedAt,
      success: true,
      result: {
        cartUrl: cart.url,
        game: gameForJob(job),
        shipTo: 'manual',
        addressOnCart: false,
        warnings: [
          `${reason} Cards already in the cart were left there. This order holds the queue until the cart is empty.`,
        ],
        lines: [],
        cart: { itemCount: cart.itemCount, totalLabel: cart.totalLabel },
      },
    });
    log(`Order ${job.orderId}: holds the queue (${cart.itemCount} item(s) still in the cart).`);
    return true;
  } catch (error) {
    if (error instanceof CardmarketBotCheckError) {
      session = { state: 'bot_check', username: null, message: SESSION_MESSAGES.bot_check };
      await reportResult({
        orderId: job.orderId,
        claimedAt: job.claimedAt,
        success: false,
        requeue: true,
      });
      log(`Order ${job.orderId}: paused (bot_check); stays in the queue.`);
      return true;
    }
    log(
      `Could not read the cart after the failure, so order ${job.orderId} was not left holding the queue. ${errorMessage(error)}`
    );
    return false;
  }
}

function gameForJob(job: Job): string {
  try {
    return assertSingleCardmarketGameForLines(job.shipment.items);
  } catch {
    return 'Magic';
  }
}

/**
 * The card is already in the cart. Keep looking until a person empties it, then the next
 * order can start. This order is not added again. An address that is not on the order yet
 * is saved. Nothing is paid, and a payment page is not touched.
 */
async function noteIfHumanEmptiedCart(blocker: CartBlocker): Promise<void> {
  if (!blocker.game) return;
  if (Date.now() - lastCartWatchAt < CART_WATCH_MS) return;

  const fulfillment = browserSession();
  try {
    const pageUrl = await fulfillment.currentUrl({ readOnly: true });
    if (/checkout|payment|paypal/i.test(pageUrl)) {
      lastCartWatchAt = Date.now();
      return;
    }
    let cart = await fulfillment.getCartSummary(blocker.game, { readOnly: true });
    if (cart.itemCount <= 0) {
      cart = await fulfillment.getCartSummary(blocker.game, { reload: true });
    }
    lastCartWatchAt = Date.now();
    if (cartIsConfirmedEmpty(cart.itemCount, cart.totalLabel)) {
      const released = await post<{ released: boolean }>('release-empty', { orderId: blocker.orderId });
      if (released.released) {
        log(
          `Order ${blocker.orderId} was added once and the cart is empty now. It was not added again.`
        );
      }
      addressRetryAt = 0;
      topUpRetryAt = 0;
      cartOccupied = false;
      return;
    }
    const ordered = blocker.items?.length ?? 0;
    const missing = copiesStillNeeded(cart.itemCount, ordered);
    const copyLimit = blocker.copyLimit === true;
    if (
      missing != null &&
      missing > 0 &&
      !copyLimit &&
      blocker.items &&
      blocker.items.length > 0 &&
      blocker.shipping &&
      Date.now() >= topUpRetryAt
    ) {
      log(`Order ${blocker.orderId}: cart has ${cart.itemCount} of ${ordered}. Adding the missing ${missing}.`);
      try {
        const result = await preparePullforgeOrderInCardmarket(
          fulfillment,
          { orderId: blocker.orderId, shipping: blocker.shipping, items: blocker.items },
          { interactiveLogin: false, topUp: true }
        );
        await reportResult({ orderId: blocker.orderId, topUp: true, success: true, result });
        topUpRetryAt = 0;
        log(
          `Order ${blocker.orderId}: cart now shows ${result.cart.itemCount} of ${ordered}` +
            (result.addressOnCart ? ', address on the order.' : '. Address is still not on the order.')
        );
      } catch (error) {
        if (error instanceof CardmarketBotCheckError) throw error;
        const message = errorMessage(error);
        // Only Cardmarket's new-buyer copy limit. Any other shortfall keeps trying sellers.
        const atCopyLimit = /maximum amount of items/i.test(message);
        if (atCopyLimit && blocker.shipping && blocker.game) {
          let addressOnCart = false;
          try {
            const state = await fulfillment.cartAddressState(blocker.shipping);
            if (state !== 'match') {
              await fulfillment.setCartShippingAddress(blocker.shipping, blocker.game);
            }
            const after = await fulfillment.cartAddressState(blocker.shipping);
            addressOnCart = after === 'match';
          } catch (addressError) {
            if (addressError instanceof CardmarketBotCheckError) throw addressError;
            addressOnCart = false;
            log(
              `Address was not saved for order ${blocker.orderId}. ${errorMessage(addressError)}`
            );
          }
          await reportResult({
            orderId: blocker.orderId,
            needsHuman: true,
            itemCount: cart.itemCount,
            cardName: blocker.items?.[0]?.cardName ?? 'this card',
            addressOnCart,
          });
          topUpRetryAt = Number.POSITIVE_INFINITY;
          log(
            `Order ${blocker.orderId}: ${cart.itemCount} of ${ordered} are in the cart. A person has to add the rest.` +
              (addressOnCart ? ' The address is on the order.' : ' The address is not on the order yet.')
          );
          return;
        }
        const stopped = message.includes('cannot be told apart') || atCopyLimit;
        topUpRetryAt = stopped ? Number.POSITIVE_INFINITY : Date.now() + 45_000;
        log(
          topUpRetryAt === Number.POSITIVE_INFINITY
            ? `Order ${blocker.orderId}: the cart is short and the missing cards are different printings, so nothing else was added. ${message}`
            : `Order ${blocker.orderId}: the missing cards were not added. Trying again in 45s. ${message}`
        );
      }
      return;
    }
    // Still short, and Cardmarket has not refused the rest. Do not open the address list yet.
    if (missing != null && missing > 0 && !copyLimit) return;
    if (cart.itemCount > 0 && blocker.shipping && Date.now() >= addressRetryAt) {
      try {
        const state = await fulfillment.cartAddressState(blocker.shipping);
        if (state === 'other' || (copyLimit && state !== 'match')) {
          await fulfillment.setCartShippingAddress(blocker.shipping, blocker.game);
          addressRetryAt = 0;
          log(`Saved the shipping address for order ${blocker.orderId}.`);
        }
      } catch (error) {
        if (error instanceof CardmarketBotCheckError) throw error;
        addressRetryAt = Date.now() + 45_000;
        log(
          `Address was not saved for order ${blocker.orderId}. Trying again in 45s. ${errorMessage(error)}`
        );
      }
    }
  } catch (error) {
    if (error instanceof CardmarketBotCheckError) {
      // Leave the check on screen. Reloading it starts a new one.
      lastCartWatchAt = Date.now() + 2 * 60_000;
      log(`Order ${blocker.orderId}: security check is up. Leaving that window alone.`);
      return;
    }
    log(`Could not read the cart for order ${blocker.orderId}: ${errorMessage(error)}`);
    lastCartWatchAt = Date.now();
  }
}

async function tick(): Promise<void> {
  if (cartBlockedBy) {
    // One look: empty cart releases the hold. An unsaved address is saved. Nothing is paid.
    const seen = await inspectSession('readonly');
    if (seen.state === 'idle' || session?.state !== 'idle') session = seen;
    const res = await heartbeat(false);
    if (res.blockedBy) {
      if (session?.state === 'idle') await noteIfHumanEmptiedCart(res.blockedBy);
      return;
    }
  }

  // A security check belongs to the person in that window. Read it only — do not load another page over it.
  const waitingOnPerson = session?.state === 'bot_check' || session?.state === 'needs_login';
  session = await inspectSession(waitingOnPerson ? 'readonly' : 'blank');

  if (session.state === 'no_browser' && START_CHROME) {
    await ensureCdpChrome().catch((error) => log(errorMessage(error)));
  }

  let status = await heartbeat(false);
  if (status.blockedBy) return;

  if (session.state === 'needs_login' && hasLoginCredentials() && !autoLoginTried) {
    autoLoginTried = true;
    session = await tryAutoLogin();
    status = await heartbeat(false);
  }
  if (session.state === 'idle') autoLoginTried = false;

  if (session.state !== 'idle' || status.queued === 0 || status.blockedBy) return;
  // The cart still had items on the last look. Wait before claiming again.
  if (cartOccupied && Date.now() - lastCartWatchAt < CART_WATCH_MS) {
    if (session && !session.message) {
      session = {
        ...session,
        message: 'The cart still has items. The next order waits until that cart is empty.',
      };
    }
    return;
  }

  const claimed = await heartbeat(true);
  if (!claimed.job) return;

  // One cart. Do not put the next order in until this game's cart is empty.
  const fulfillment = browserSession();
  try {
    const cart = await fulfillment.getCartSummary(gameForJob(claimed.job));
    lastCartWatchAt = Date.now();
    if (cart.itemCount !== 0) {
      cartOccupied = true;
      session = {
        state: 'idle',
        username: session?.username ?? null,
        message:
          cart.itemCount > 0
            ? `The cart still has ${cart.itemCount} item(s). The next order waits until that cart is empty.`
            : 'The cart could not be read. The next order waits until the cart can be seen and is empty.',
      };
      await reportResult({
        orderId: claimed.job.orderId,
        claimedAt: claimed.job.claimedAt,
        success: false,
        requeue: true,
      });
      log(session.message);
      return;
    }
    cartOccupied = false;
  } catch (error) {
    cartOccupied = true;
    lastCartWatchAt = Date.now();
    await reportResult({
      orderId: claimed.job.orderId,
      claimedAt: claimed.job.claimedAt,
      success: false,
      requeue: true,
    }).catch((reportError) => log(`Could not put the order back: ${errorMessage(reportError)}`));
    log(`Could not read the cart, so order ${claimed.job.orderId} stays queued. ${errorMessage(error)}`);
    return;
  }

  await runJob(claimed.job);
}

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  log(`${signal} received — stopping.`);
  if (currentJob) {
    const { job, fulfillment } = currentJob;
    await fulfillment.abort();
    await post('result', {
      orderId: job.orderId,
      claimedAt: job.claimedAt,
      success: false,
      requeue: true,
    }).catch((error) => log(`Could not put order ${job.orderId} back: ${errorMessage(error)}`));
    log(`Order ${job.orderId} was put back in the queue.`);
  }
  process.exit(0);
}

async function main(): Promise<void> {
  if (!KEY) {
    console.error('Missing FULFILLMENT_SCRIPT_KEY (same value as in the app .env).');
    process.exit(1);
  }
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  log(
    `Started on ${HOST}. Pullforge: ${BASE} · Chrome: ${config.cdpUrl} · rules: ${config.sellerRules.sellerCountries.join('/')}, ` +
      `min ${config.sellerRules.minSellerSales} sales, condition ${config.sellerRules.minCondition ?? 'any'}+, ` +
      `language ${config.sellerRules.languages?.join('/') || 'any'} · automatic sign-in: ${hasLoginCredentials() ? 'on' : 'off'}`
  );
  if (START_CHROME) {
    await ensureCdpChrome().catch((error) => log(errorMessage(error)));
  }

  let lastLogged = '';
  while (!stopping) {
    let timer: NodeJS.Timeout | undefined;
    try {
      const hung = new Promise<'hung'>((resolve) => {
        timer = setTimeout(() => resolve('hung'), JOB_TIMEOUT_MS + 90_000);
      });
      const outcome = await Promise.race([tick().then(() => 'ok' as const), hung]);
      if (outcome === 'hung') {
        log('A queue step did not finish. Restarting so the line cannot stay stuck.');
        if (currentJob) {
          await post('result', {
            orderId: currentJob.job.orderId,
            claimedAt: currentJob.job.claimedAt,
            success: false,
            requeue: true,
          }).catch((error) => log(`Could not put the order back: ${errorMessage(error)}`));
        }
        process.exit(1);
      }
      const summary = cartBlockedBy
        ? `waiting: cart of order ${cartBlockedBy} is not paid yet`
        : `${session?.state ?? 'starting'}${session?.message ? ` — ${session.message}` : ''}`;
      if (summary !== lastLogged) {
        log(`Status: ${summary}`);
        lastLogged = summary;
      }
    } catch (error) {
      log(`Tick failed: ${errorMessage(error)}`);
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (EXIT_ON_NEW_BUILD && startBuildId && readBuildId() !== startBuildId && readBuildId()) {
      log('A new app build was deployed — restarting to load the new code.');
      process.exit(0);
    }
    await sleep(POLL_MS);
  }
}

void main();

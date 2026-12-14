import type { BrowserContext, Page } from 'playwright';
import type { CardmarketBrowserConfig } from './config';
import { CARDMARKET_LOGIN_URL, isCardmarketLoggedIn } from './login-state';
import { enforceSingleTab, gotoOnSingleTab } from './single-tab';
import { persistCardmarketStorageState } from './persist-session';
import { assertNotBotBlocked } from './bot-guard';

const AGENT_CHROME_HINT =
  'Sign in inside the Chrome window opened by npm run cardmarket:agent (profile .cardmarket/chrome-mkm-profile). ' +
  'Your normal Chrome profile is separate — logging in there does not count.';

export function isAutoWaitLoginEnabled(): boolean {
  return process.env.CARDMARKET_AUTO_WAIT_LOGIN === 'true';
}

/**
 * Fill the login form in the attached Chrome when env credentials exist.
 * Cardmarket accepts the username, not the email. The submit control is the form's submit
 * field. Reloading the login page brings the security check back, so a form that is already
 * open is used as it is, and a failed sign-in stays on that page.
 */
export async function tryCardmarketEnvCredentialLogin(page: Page): Promise<boolean> {
  const username = process.env.CARDMARKET_BROWSER_USERNAME?.trim();
  const password = process.env.CARDMARKET_BROWSER_PASSWORD?.trim();
  if (!username || !password) {
    return false;
  }
  if (await isCardmarketLoggedIn(page)) return true;

  const formAlreadyOpen = await page
    .locator('input[type="password"]')
    .first()
    .isVisible()
    .catch(() => false);
  if (!formAlreadyOpen) {
    await gotoOnSingleTab(page, CARDMARKET_LOGIN_URL);
  }
  await assertNotBotBlocked(page);

  const form = page.locator('form').filter({ has: page.locator('input[type="password"]') }).first();
  const passField = form.locator('input[type="password"]').first();
  if (!(await passField.isVisible().catch(() => false))) {
    return false;
  }
  await form.locator('input[name="username"], input[type="text"], #username').first().fill(username);
  await passField.fill(password);
  await form.locator('input[type="submit"], button[type="submit"]').first().click();

  await page
    .waitForFunction(
      () => {
        if (/just a moment/i.test(document.title)) return true;
        for (const el of document.querySelectorAll('a')) {
          if (/logout/i.test(el.getAttribute('href') ?? '')) return true;
        }
        return false;
      },
      { timeout: 20_000 }
    )
    .catch(() => undefined);

  await assertNotBotBlocked(page);
  return isCardmarketLoggedIn(page);
}

/**
 * Opens MKM login in agent Chrome and polls until the user finishes (CAPTCHA / 2FA in browser).
 */
export async function waitForManualCardmarketLogin(
  page: Page,
  context: BrowserContext,
  config: CardmarketBrowserConfig,
  options?: { timeoutMs?: number; log?: (msg: string) => void }
): Promise<void> {
  const fromEnv = Number.parseInt(process.env.CARDMARKET_LOGIN_WAIT_MS ?? '', 10);
  const timeoutMs = options?.timeoutMs ?? (Number.isFinite(fromEnv) ? fromEnv : 120_000);
  const log = options?.log ?? console.log;

  await gotoOnSingleTab(page, CARDMARKET_LOGIN_URL);
  await page.bringToFront();
  await assertNotBotBlocked(page);

  log(`[cardmarket] ${AGENT_CHROME_HINT}`);
  log('[cardmarket] Waiting for you to finish login in that Chrome window...');

  const started = Date.now();
  while ((Date.now() - started) < timeoutMs) {
    if (await isCardmarketLoggedIn(page)) {
      await gotoOnSingleTab(page, config.gameBasePath);
      if (await isCardmarketLoggedIn(page)) {
        await persistCardmarketStorageState(context, config.storageStatePath);
        log('[cardmarket] Login detected — session saved.');
        return;
      }
    }
    await page.waitForTimeout(2000);
  }

  throw new Error(
    `Cardmarket login timed out after ${Math.round(timeoutMs / 60_000)} minutes. ${AGENT_CHROME_HINT}`
  );
}

export async function ensureCardmarketLoggedInLocally(
  page: Page,
  context: BrowserContext,
  config: CardmarketBrowserConfig,
  log?: (msg: string) => void
): Promise<void> {
  await enforceSingleTab(page);
  if (await tryCardmarketEnvCredentialLogin(page)) {
    await persistCardmarketStorageState(context, config.storageStatePath);
    log?.('[cardmarket] Logged in via CARDMARKET_BROWSER_USERNAME/PASSWORD.');
    return;
  }
  await waitForManualCardmarketLogin(page, context, config, { log });
}

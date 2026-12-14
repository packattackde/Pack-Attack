import type { Page } from 'playwright';

const BOT_HINTS = [
  /verify you are human/i,
  /checking your browser/i,
  /just a moment/i,
  /attention required/i,
  /cf-browser-verification/i,
  /challenge-platform/i,
  /bot check/i,
  /captcha/i,
  /turnstile/i,
  /hcaptcha/i,
  /recaptcha/i,
  /ddos protection/i,
  /security check/i,
];

const BOT_CHECK_MESSAGE =
  'Cardmarket is showing its security check ("Verify you are human"). ' +
  'A person has to pass it in the Cardmarket browser window; the automation never clicks it.';

export class CardmarketBotCheckError extends Error {
  constructor(message: string = BOT_CHECK_MESSAGE) {
    super(message);
    this.name = 'CardmarketBotCheckError';
  }
}

async function isBotCheckShown(page: Page): Promise<boolean> {
  if (/challenges\.cloudflare\.com/i.test(page.url())) {
    return true;
  }

  const title = (await page.title().catch(() => '')) ?? '';
  const bodyText =
    (await page
      .evaluate(() => (document.body?.innerText ?? '').slice(0, 2000))
      .catch(() => '')) ?? '';
  const haystack = `${title}\n${bodyText}`;
  if (BOT_HINTS.some((re) => re.test(haystack))) {
    return true;
  }

  const cfIframe = page.locator('iframe[src*="challenges.cloudflare"], iframe[src*="turnstile"]');
  return cfIframe.first().isVisible().catch(() => false);
}

/** Fail fast instead of hanging on Cloudflare / bot walls. */
export async function assertNotBotBlocked(page: Page): Promise<void> {
  if (await isBotCheckShown(page)) {
    throw new CardmarketBotCheckError();
  }
}

let lastNavigationAt = 0;

function minNavigationIntervalMs(): number {
  const raw = Number(process.env.CARDMARKET_MIN_NAV_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 400;
}

/**
 * Navigate on the single tab. The "Just a moment…" interstitial often forwards to the real page
 * by itself after a few seconds, so give it a short while before reporting a security check.
 * Nothing is clicked or filled in here.
 */
export async function gotoCardmarket(
  page: Page,
  url: string,
  timeoutMs = 45_000
): Promise<void> {
  const { enforceSingleTab } = await import('./single-tab');
  await enforceSingleTab(page);

  // A short gap between page loads. Set CARDMARKET_MIN_NAV_INTERVAL_MS to widen it.
  const wait = lastNavigationAt + minNavigationIntervalMs() - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
  lastNavigationAt = Date.now();

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });

  const graceUntil = Date.now() + 12_000;
  while (await isBotCheckShown(page)) {
    if (Date.now() >= graceUntil) {
      throw new CardmarketBotCheckError();
    }
    await page.waitForTimeout(2000);
  }
  await enforceSingleTab(page);
}

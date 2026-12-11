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

/** Fill login form in the attached real Chrome when env credentials exist. */
export async function tryCardmarketEnvCredentialLogin(page: Page): Promise<boolean> {
  const username = process.env.CARDMARKET_BROWSER_USERNAME?.trim();
  const password = process.env.CARDMARKET_BROWSER_PASSWORD?.trim();
  if (!username || !password) {
    return false;
  }

  await gotoOnSingleTab(page, CARDMARKET_LOGIN_URL);
  await assertNotBotBlocked(page);

  const userField = page
    .locator('input[name="username"], input[name="email"], input[type="email"], #username')
    .first();
  const passField = page.locator('input[name="password"], input[type="password"]').first();
  if (!(await userField.isVisible().catch(() => false))) {
    return false;
  }

  await userField.fill(username);
  await passField.fill(password);
  await page
    .getByRole('button', { name: /log in|sign in|login/i })
    .first()
    .click();
  await page.waitForTimeout(3000);
  await gotoOnSingleTab(page, 'https://www.cardmarket.com/en/Magic');
  return await isCardmarketLoggedIn(page);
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

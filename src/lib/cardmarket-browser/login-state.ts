import type { BrowserContext, Page } from 'playwright';

/** Site-wide login — never under `/Magic/` or other games (that path 404s). */
export const CARDMARKET_LOGIN_URL = 'https://www.cardmarket.com/en/Account/Login';

/** Prefer a tab that is already logged in (avoids Playwright navigation + bot checks). */
export async function pickCardmarketPage(context: BrowserContext): Promise<Page | null> {
  const mkmPages = context.pages().filter((p) => p.url().includes('cardmarket.com'));
  for (const p of mkmPages) {
    if (await isCardmarketLoggedIn(p)) {
      return p;
    }
  }
  const notLogin = mkmPages.find((p) => !/\/Account\/Login/i.test(p.url()));
  return notLogin ?? mkmPages[0] ?? null;
}

/** True when Cardmarket shows an authenticated session (CDP / Playwright page). */
export async function isCardmarketLoggedIn(page: Page): Promise<boolean> {
  const logoutButton = page.getByRole('button', { name: 'Log out' });
  if (await logoutButton.isVisible().catch(() => false)) {
    return true;
  }

  const logoutLink = page.getByRole('link', { name: /log out/i });
  if (await logoutLink.isVisible().catch(() => false)) {
    return true;
  }

  const logoutHref = page.locator('a[href*="/Account/Logout"], a[href*="Logout"]').first();
  if (await logoutHref.isVisible().catch(() => false)) {
    return true;
  }

  const inlineUser = page.locator(
    'input[name="username"], input[name="userName"], input#username, input[placeholder*="Username" i]'
  );
  if (await inlineUser.first().isVisible().catch(() => false)) {
    return false;
  }

  if (/\/Account\/Login/i.test(page.url())) {
    return false;
  }

  const signUpInHeader = page.getByRole('link', { name: /^sign up$/i });
  const loginInHeader = page.getByRole('link', { name: /^log in$/i });
  if (
    (await signUpInHeader.isVisible().catch(() => false)) &&
    (await loginInHeader.isVisible().catch(() => false))
  ) {
    return false;
  }

  return false;
}

export const CARDMARKET_LOGIN_HINT =
  `Not logged in in the Pullforge agent Chrome (.cardmarket/chrome-mkm-profile). ` +
  `Run npm run cardmarket:agent, open ${CARDMARKET_LOGIN_URL} in that window only (not /Magic/Account/Login), sign in, then retry auto-fill.`;

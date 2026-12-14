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

/**
 * True when Cardmarket shows an authenticated session. One page read — role lookups walk the
 * whole accessibility tree and were costing many seconds on a cart page. Nothing is clicked.
 */
export async function isCardmarketLoggedIn(page: Page): Promise<boolean> {
  const state = await page
    .evaluate(() => {
      // No nested functions. The runner rewrites those, and this check then throws in the page.
      for (const el of document.querySelectorAll('a, button, [role="button"]')) {
        const href = el.getAttribute('href') ?? '';
        const text = `${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`.replace(/\s+/g, ' ');
        if (/logout/i.test(href) || /log\s*out/i.test(text)) return 'out';
      }
      if (document.querySelector('input[name="username"], input[name="userName"], input#username')) {
        return 'form';
      }
      if (/\/Account\/Login/i.test(location.pathname)) return 'form';
      let signUp = false;
      let logIn = false;
      for (const el of document.querySelectorAll('a')) {
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (/^sign up$/i.test(text)) signUp = true;
        if (/^log in$/i.test(text)) logIn = true;
      }
      if (signUp && logIn) return 'anon';
      return 'no';
    })
    .catch(() => 'no');
  return state === 'out';
}

export const CARDMARKET_LOGIN_HINT =
  `Not logged in in the Pullforge agent Chrome (.cardmarket/chrome-mkm-profile). ` +
  `Run npm run cardmarket:agent, open ${CARDMARKET_LOGIN_URL} in that window only (not /Magic/Account/Login), sign in, then retry auto-fill.`;

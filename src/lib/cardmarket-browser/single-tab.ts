import type { BrowserContext, Page } from 'playwright';
import { CARDMARKET_LOGIN_URL, pickCardmarketPage } from './login-state';

const guardedContexts = new WeakSet<BrowserContext>();

export const SINGLE_TAB_ERROR =
  'Agent Chrome must stay on one tab. Run npm run cardmarket:agent and use only that window — close extra tabs, then retry.';

/** Close every tab except `keep` (localhost, about:blank, duplicates — all go). */
export async function closeAllTabsExcept(context: BrowserContext, keep: Page): Promise<void> {
  for (const p of [...context.pages()]) {
    if (p === keep || p.isClosed()) continue;
    await p.close().catch(() => undefined);
  }
}

/**
 * If Cardmarket (or anything) opens a popup tab, steal its URL onto `keep` and close the popup.
 * Hard rule: never more than one tab in agent Chrome during automation.
 */
export function installSingleTabGuard(
  context: BrowserContext,
  getKeep: () => Page | null
): void {
  if (guardedContexts.has(context)) return;
  guardedContexts.add(context);

  context.on('page', (popup) => {
    void (async () => {
      const keep = getKeep();
      if (!keep || popup === keep || popup.isClosed()) return;

      try {
        await popup.waitForLoadState('domcontentloaded', { timeout: 8000 });
      } catch {
        /* closed early */
      }

      const popupUrl = popup.url();
      await popup.close().catch(() => undefined);

      if (
        keep &&
        !keep.isClosed() &&
        popupUrl &&
        !popupUrl.startsWith('about:') &&
        !popupUrl.startsWith('chrome-extension:')
      ) {
        await keep.goto(popupUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => undefined);
      }

      await closeAllTabsExcept(context, keep);
    })();
  });
}

/** One tab for all automation — never create another. */
export async function acquireSingleCardmarketTab(context: BrowserContext): Promise<Page> {
  let page = await pickCardmarketPage(context);
  if (!page) {
    const open = context.pages().filter((p) => !p.isClosed());
    page = open[0] ?? null;
  }
  if (!page) {
    throw new Error(SINGLE_TAB_ERROR);
  }

  await closeAllTabsExcept(context, page);
  return page;
}

export async function enforceSingleTab(page: Page): Promise<void> {
  await closeAllTabsExcept(page.context(), page);
}

/** Navigate on the sole tab (never open login in a second tab). */
export async function gotoOnSingleTab(page: Page, url: string): Promise<void> {
  await enforceSingleTab(page);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await enforceSingleTab(page);
}

export { CARDMARKET_LOGIN_URL };

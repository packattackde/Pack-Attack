import { chromium, type Browser, type BrowserContext, type Page, type Route } from 'playwright';
import type { CardmarketBrowserConfig } from './config';
import {
  acquireSingleCardmarketTab,
  closeAllTabsExcept,
  installSingleTabGuard,
} from './single-tab';
import { applyStorageStateFile } from './apply-storage-state';
import { syncCardmarketSessionFromServer } from './fetch-server-session';

const lightPages = new WeakSet<Page>();

/** Card images and fonts are most of a Cardmarket page. The cart only needs the text. */
async function lightenPage(page: Page): Promise<void> {
  if (lightPages.has(page)) return;
  lightPages.add(page);
  const handler = (route: Route) => {
    const type = route.request().resourceType();
    if (type === 'image' || type === 'media' || type === 'font') {
      void route.abort();
      return;
    }
    void route.continue();
  };
  await page.route('**/*', handler);
}

/** Chrome is not running / not reachable over remote debugging. */
export class CardmarketBrowserUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CardmarketBrowserUnavailableError';
  }
}

/**
 * Uses your real Chrome (remote debugging) — not Playwright-launched Chromium.
 * Cardmarket bot checks block automated browser launches; CDP attach does not.
 */
export class CardmarketBrowserSession {
  private browser: Browser | null = null;
  private activePage: Page | null = null;
  private tabGuardInstalled = false;
  private storageApplied = false;
  private aborted = false;

  constructor(private readonly config: CardmarketBrowserConfig) {}

  private ensureTabGuard(context: BrowserContext): void {
    if (this.tabGuardInstalled) return;
    installSingleTabGuard(context, () => this.activePage);
    this.tabGuardInstalled = true;
  }

  /**
   * Stop for good: disconnect and refuse every further page access. Used when a job is cut off
   * (timeout / shutdown) so that steps still in flight cannot reconnect and keep clicking.
   */
  async abort(): Promise<void> {
    this.aborted = true;
    await this.close().catch(() => undefined);
  }

  /**
   * Look only: the Cardmarket tab (or the first tab) as it is. Unlike getPage() this closes no
   * other tabs, installs no popup guard and applies no cookies — for when a person may be using
   * the browser (e.g. paying a cart, where the payment provider opens its own window).
   */
  async peekPage(): Promise<Page | null> {
    if (this.aborted) {
      throw new Error('Cardmarket job was aborted.');
    }
    if (!this.browser) {
      try {
        this.browser = await chromium.connectOverCDP(this.config.cdpUrl, { timeout: 8000 });
      } catch {
        throw new CardmarketBrowserUnavailableError(
          `Cannot connect to the Cardmarket Chrome at ${this.config.cdpUrl}.`
        );
      }
    }
    const pages = (this.browser.contexts()[0]?.pages() ?? []).filter((p) => !p.isClosed());
    return pages.find((p) => p.url().includes('cardmarket.com')) ?? pages[0] ?? null;
  }

  async getPage(): Promise<Page> {
    if (this.aborted) {
      throw new Error('Cardmarket job was aborted.');
    }
    if (!this.browser) {
      const cdpUrl = this.config.cdpUrl;
      try {
        this.browser = await chromium.connectOverCDP(cdpUrl, { timeout: 8000 });
      } catch {
        throw new CardmarketBrowserUnavailableError(
          `Cannot connect to the Cardmarket Chrome at ${cdpUrl}. On the server: systemctl status pullforge-mkm-chrome. ` +
            'On a PC: npm run cardmarket:agent.'
        );
      }
    }

    const context = this.browser.contexts()[0];
    if (!context) {
      throw new CardmarketBrowserUnavailableError(
        'The Cardmarket Chrome has no browser context. Restart it (server: systemctl restart pullforge-mkm-chrome; PC: npm run cardmarket:agent).'
      );
    }

    this.ensureTabGuard(context);

    if (!this.storageApplied) {
      if (this.config.applyStoredSession) {
        await syncCardmarketSessionFromServer(this.config).catch(() => false);
        await applyStorageStateFile(context, this.config.storageStatePath);
      }
      this.storageApplied = true;
    }

    if (this.activePage && !this.activePage.isClosed()) {
      await closeAllTabsExcept(context, this.activePage);
      await lightenPage(this.activePage);
      return this.activePage;
    }

    this.activePage = await acquireSingleCardmarketTab(context);
    await closeAllTabsExcept(context, this.activePage);
    await lightenPage(this.activePage);
    return this.activePage;
  }

  async getContext(): Promise<BrowserContext> {
    await this.getPage();
    const context = this.browser?.contexts()[0];
    if (!context) {
      throw new Error('Chrome has no browser context. Restart npm run cardmarket:agent.');
    }
    return context;
  }

  /** Re-scan Chrome tabs (e.g. after manual login in another tab). */
  clearActivePage(): void {
    this.activePage = null;
  }

  pinActivePage(page: Page): void {
    this.activePage = page;
  }

  /** Disconnect Playwright from Chrome; does not quit the user’s browser. */
  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.activePage = null;
      this.tabGuardInstalled = false;
    }
  }
}

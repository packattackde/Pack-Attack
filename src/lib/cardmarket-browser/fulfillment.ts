import type { Page } from 'playwright';
import type { CardmarketBrowserConfig } from './config';
import { toCardmarketCountryLabel } from './country-codes';
import {
  cardmarketArticleUrl,
  cardmarketProductSearchUrl,
  cardmarketShoppingCartUrl,
} from './links';
import { CardmarketBrowserSession } from './browser-session';
import { assertNotBotBlocked, CardmarketBotCheckError, gotoCardmarket } from './bot-guard';
import { addCheapestListingMatchingRules, scrapeProductListings } from './listings';
import { listingMatchesRules, withListingFilters } from './seller-rules';
import {
  parseProductHref,
  cardmarketSearchQuery,
  pickProductCandidate,
  type ProductCandidate,
  type ProductMatchedBy,
  type WantedPrinting,
} from './product-match';
import type { CartSummary, PrepareCartResult, SelectedListing, ShippingAddressInput } from './types';
import type { ParsedListing } from './seller-rules';
import { CARDMARKET_LOGIN_HINT, isCardmarketLoggedIn, pickCardmarketPage } from './login-state';
import { enforceSingleTab } from './single-tab';
import {
  ensureCardmarketLoggedInLocally,
  isAutoWaitLoginEnabled,
  tryCardmarketEnvCredentialLogin,
} from './local-session';

/** The search could not be narrowed to one printing — the admin has to pick the product. */
export class CardmarketProductMatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CardmarketProductMatchError';
  }
}

/** The Cardmarket browser is not signed in — a person has to log in there. */
export class CardmarketLoginRequiredError extends Error {
  constructor(
    message = 'The Cardmarket browser is not logged in. Open the remote view, sign in to Cardmarket, then retry.'
  ) {
    super(message);
    this.name = 'CardmarketLoginRequiredError';
  }
}

export type CardmarketSessionState = 'ok' | 'needs_login' | 'bot_check';

/** How many search result pages are read before giving up on finding the printing. */
const MAX_SEARCH_PAGES = 4;

export class CardmarketBrowserFulfillment {
  private readonly session: CardmarketBrowserSession;

  constructor(private readonly config: CardmarketBrowserConfig) {
    this.session = new CardmarketBrowserSession(config);
  }

  async close(): Promise<void> {
    await this.session.close();
  }

  /** Disconnect and make every later step of this instance fail (job timeout / shutdown). */
  async abort(): Promise<void> {
    await this.session.abort();
  }

  /**
   * Sign in with CARDMARKET_BROWSER_USERNAME / CARDMARKET_BROWSER_PASSWORD (from the environment,
   * never from code). Returns false when no credentials are configured or the login did not go
   * through. A security check is not worked around: it surfaces as CardmarketBotCheckError.
   */
  async loginWithEnvCredentials(): Promise<boolean> {
    const page = await this.session.getPage();
    return tryCardmarketEnvCredentialLogin(page);
  }

  async ensureLoggedIn(): Promise<{ username: string | null }> {
    const workPage = await this.session.getPage();
    await enforceSingleTab(workPage);
    const context = workPage.context();
    let loggedInPage: Page = workPage;
    const picked = await pickCardmarketPage(context);
    if (picked && (await isCardmarketLoggedIn(picked))) {
      loggedInPage = picked;
    } else if (!(await isCardmarketLoggedIn(loggedInPage))) {
      if (isAutoWaitLoginEnabled()) {
        await ensureCardmarketLoggedInLocally(workPage, context, this.config);
        this.session.clearActivePage();
        loggedInPage = await this.session.getPage();
      }
      if (!(await isCardmarketLoggedIn(loggedInPage))) {
        throw new Error(CARDMARKET_LOGIN_HINT);
      }
    }

    this.session.pinActivePage(loggedInPage);
    await dismissCookieBanner(loggedInPage);
    await assertNotBotBlocked(loggedInPage);
    const userBlock = loggedInPage.locator('h6').filter({ hasText: /\(.+\)/ }).first();
    const username = (await userBlock.textContent())?.split('(')[0]?.trim() ?? null;
    return { username };
  }

  /**
   * Where does the browser stand with Cardmarket?
   * - `navigate: true` opens the game start page first (use when the session is believed to be fine).
   * - `navigate: false` only looks at the page that is already open, so a person who is logging in
   *   or passing the security check in that window is never interrupted.
   */
  async checkSession(options: { navigate: boolean; readOnly?: boolean }): Promise<{
    state: CardmarketSessionState;
    username: string | null;
  }> {
    // readOnly: do not even tidy up tabs (a person may be paying in this browser).
    const page = options.readOnly ? await this.session.peekPage() : await this.session.getPage();
    if (!page) return { state: 'needs_login', username: null };
    let botCheck = false;
    try {
      if (options.navigate && !options.readOnly) {
        await gotoCardmarket(page, this.config.gameBasePath);
        await dismissCookieBanner(page);
      } else {
        await assertNotBotBlocked(page);
      }
    } catch (error) {
      if (!(error instanceof CardmarketBotCheckError)) throw error;
      botCheck = true;
    }

    // A visible "Log out" control wins over the text heuristics of the security-check detection.
    if (await isCardmarketLoggedIn(page)) {
      const userBlock = page.locator('h6').filter({ hasText: /\(.+\)/ }).first();
      const username =
        (await userBlock.textContent({ timeout: 3000 }).catch(() => null))?.split('(')[0]?.trim() ||
        null;
      return { state: 'ok', username };
    }
    return { state: botCheck ? 'bot_check' : 'needs_login', username: null };
  }

  /** URL of the tab the automation uses (no navigation; with readOnly no tab is touched at all). */
  async currentUrl(options: { readOnly?: boolean } = {}): Promise<string> {
    const page = options.readOnly ? await this.session.peekPage() : await this.session.getPage();
    return page?.url() ?? '';
  }

  /**
   * Add one order line: resolve the exact printing (admin-supplied product URL, or search +
   * set / collector-number match), then put the cheapest listing that satisfies the seller rules
   * in the cart. Throws instead of guessing when the printing is ambiguous.
   */
  async addPrinting(
    wanted: WantedPrinting & { productUrl?: string | null },
    game = 'Magic'
  ): Promise<{ productUrl: string; matchedBy: ProductMatchedBy | 'admin-url'; selectedListing: SelectedListing }> {
    const page = await this.session.getPage();

    let productUrl: string;
    let matchedBy: ProductMatchedBy | 'admin-url';
    if (wanted.productUrl) {
      productUrl = wanted.productUrl;
      matchedBy = 'admin-url';
    } else {
      // Search for the bare card name: Pullforge names carry version notes and numbers
      // ("Esper Sentinel (Showcase)", "Mewtwo ex - 157/128") that Cardmarket does not use.
      const query = cardmarketSearchQuery(wanted.cardName) || wanted.cardName;
      const searchUrl = cardmarketProductSearchUrl(query, { game });
      await gotoCardmarket(page, searchUrl);
      await dismissCookieBanner(page);
      const candidates = await collectProductCandidates(page, query);
      let match = pickProductCandidate(candidates, wanted);

      // Cards with many printings spread over several result pages; look a few pages further
      // when the right card / set was not on the pages seen so far.
      for (
        let site = 2;
        site <= MAX_SEARCH_PAGES && !match.ok && (match.kind === 'no-set' || match.kind === 'no-name');
        site++
      ) {
        const known = new Set(candidates.map((c) => c.href));
        await gotoCardmarket(page, `${searchUrl}&site=${site}`);
        const more = (
          await collectProductCandidates(page, query, 8_000).catch(
            (error): ProductCandidate[] => {
              if (error instanceof CardmarketProductMatchError) return []; // page past the last one
              throw error;
            }
          )
        ).filter((c) => !known.has(c.href));
        if (more.length === 0) break;
        candidates.push(...more);
        match = pickProductCandidate(candidates, wanted);
      }

      if (!match.ok) {
        throw new CardmarketProductMatchError(match.reason);
      }
      productUrl = absoluteCardmarketUrl(match.candidate.href);
      matchedBy = match.matchedBy;
    }

    await gotoCardmarket(page, withListingFilters(productUrl, this.config.sellerRules));
    await dismissCookieBanner(page);
    const pick = await addCheapestListingMatchingRules(page, this.config.sellerRules);
    return { productUrl, matchedBy, selectedListing: toSelectedListing(pick) };
  }

  async getCartSummary(game = 'Magic'): Promise<CartSummary> {
    const page = await this.session.getPage();
    const url = cardmarketShoppingCartUrl({ game });
    await gotoCardmarket(page, url);
    await dismissCookieBanner(page);
    return readCartSummary(page, url);
  }

  async emptyCart(game = 'Magic'): Promise<CartSummary> {
    const page = await this.session.getPage();
    const cartUrl = cardmarketShoppingCartUrl({ game });
    await gotoCardmarket(page, cartUrl);
    await dismissCookieBanner(page);
    const removeAll = page.getByRole('button', { name: 'Remove all articles' });
    if (await removeAll.isVisible().catch(() => false)) {
      await removeAll.click();
      await page.waitForTimeout(800);
    }
    return readCartSummary(page, cartUrl);
  }

  /** Opens product search, picks first result, adds cheapest listing matching seller rules. */
  async addCheapestFromSearch(
    search: string,
    game = 'Magic'
  ): Promise<{ productUrl: string; selectedListing: SelectedListing }> {
    const page = await this.session.getPage();
    const searchUrl = cardmarketProductSearchUrl(search, { game });
    await gotoCardmarket(page, searchUrl);
    await dismissCookieBanner(page);
    const firstProduct = page.locator('a[href*="/Products/Singles/"]').first();
    await firstProduct.waitFor({ state: 'visible', timeout: 25_000 }).catch(async () => {
      await assertNotBotBlocked(page);
      throw new Error(`No product found for search: ${search}`);
    });
    const href = await firstProduct.getAttribute('href');
    if (!href) throw new Error(`No product found for search: ${search}`);
    const productUrl = absoluteCardmarketUrl(href);
    await gotoCardmarket(page, withListingFilters(productUrl, this.config.sellerRules));
    await dismissCookieBanner(page);
    const pick = await addCheapestListingMatchingRules(page, this.config.sellerRules);
    return { productUrl, selectedListing: toSelectedListing(pick) };
  }

  async addFromProductUrl(productUrl: string): Promise<SelectedListing> {
    const page = await this.session.getPage();
    await gotoCardmarket(page, withListingFilters(productUrl, this.config.sellerRules));
    await dismissCookieBanner(page);
    const pick = await addCheapestListingMatchingRules(page, this.config.sellerRules);
    return toSelectedListing(pick);
  }

  async addFromArticleId(idArticle: number): Promise<SelectedListing> {
    const page = await this.session.getPage();
    const url = cardmarketArticleUrl(idArticle);
    await gotoCardmarket(page, url);
    await dismissCookieBanner(page);
    const listings = await scrapeProductListings(page);
    const listing = listings[0];
    if (!listing || !listingMatchesRules(listing, this.config.sellerRules)) {
      throw new Error(
        `Article ${idArticle} does not match seller rules (Germany, min ${this.config.sellerRules.minSellerSales} sales).`
      );
    }
    await page.locator('button[aria-label="Put in shopping cart"]:not([disabled])').first().click();
    await page.waitForTimeout(600);
    return toSelectedListing(listing);
  }

  async setCartShippingAddress(address: ShippingAddressInput, game = 'Magic'): Promise<void> {
    const page = await this.session.getPage();
    await gotoCardmarket(page, cardmarketShoppingCartUrl({ game }));
    await dismissCookieBanner(page);

    const empty = page.getByText('Your shopping cart is empty', { exact: false });
    if (await empty.isVisible().catch(() => false)) {
      throw new Error('Cardmarket cart is empty — no listing matched seller rules or card was not found.');
    }

    const chooseButtons = page.getByRole('button', { name: 'Choose Shipping Address' });
    const count = await chooseButtons.count();
    if (count === 0) {
      throw new Error('No shipping address control on Cardmarket cart — check login session.');
    }
    for (let i = 0; i < count; i++) {
      const choose = page.getByRole('button', { name: 'Choose Shipping Address' }).nth(i);
      await choose.click();
      await page.waitForLoadState('domcontentloaded');
      await openNewCartAddressModal(page);
      await fillAddressModal(page, address);
      await selectCartShippingAddress(page, address);
      await page.waitForTimeout(600);
    }
    await enforceSingleTab(page);
  }

  async prepareCartForCustomer(options: {
    search?: string;
    productUrl?: string;
    idArticle?: number;
    resetCart?: boolean;
    shipping: ShippingAddressInput;
  }): Promise<PrepareCartResult> {
    await this.ensureLoggedIn();
    if (options.resetCart !== false) {
      await this.emptyCart();
    }

    let addedFrom: string | undefined;
    let selectedListing: SelectedListing | undefined;
    if (options.idArticle) {
      addedFrom = cardmarketArticleUrl(options.idArticle);
      selectedListing = await this.addFromArticleId(options.idArticle);
    } else if (options.productUrl) {
      addedFrom = options.productUrl;
      selectedListing = await this.addFromProductUrl(options.productUrl);
    } else if (options.search) {
      const r = await this.addCheapestFromSearch(options.search);
      addedFrom = r.productUrl;
      selectedListing = r.selectedListing;
    } else {
      throw new Error('Provide search, productUrl, or idArticle');
    }

    await this.setCartShippingAddress(options.shipping);
    const cart = await this.getCartSummary();
    return { cart, addedFrom, shippingApplied: true, selectedListing };
  }
}

function toSelectedListing(pick: ParsedListing): SelectedListing {
  return {
    seller: pick.seller,
    itemLocation: pick.itemLocation,
    salesCount: pick.salesCount,
    priceLabel: pick.priceLabel,
    condition: pick.condition ?? null,
    language: pick.language ?? null,
  };
}

function absoluteCardmarketUrl(href: string): string {
  return href.startsWith('http') ? href : `https://www.cardmarket.com${href}`;
}

/**
 * Product links on a search result page. When Cardmarket jumps straight to the product page
 * (single hit), that page itself is the only candidate.
 */
async function collectProductCandidates(
  page: Page,
  search: string,
  waitMs = 25_000
): Promise<ProductCandidate[]> {
  const currentPath = new URL(page.url()).pathname;
  if (parseProductHref(currentPath)?.cardSlug) {
    // The heading also holds the expansion name in a nested element; take the title's own text.
    const heading = await page
      .evaluate(() => {
        const h1 = document.querySelector('h1');
        if (!h1) return '';
        const own = [...h1.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? '')
          .join(' ');
        return own.trim() ? own : (h1.textContent ?? '');
      })
      .catch(() => '');
    return [{ href: currentPath, text: heading.replace(/\s+/g, ' ').trim() || search }];
  }

  const firstProduct = page.locator('a[href*="/Products/Singles/"]').first();
  await firstProduct.waitFor({ state: 'visible', timeout: waitMs }).catch(async () => {
    await assertNotBotBlocked(page);
    throw new CardmarketProductMatchError(
      `Cardmarket search returned no products for "${search}". Paste the correct Cardmarket product URL on the order line and retry.`
    );
  });

  return page.evaluate((): ProductCandidate[] => {
    const links = [...document.querySelectorAll('a[href*="/Products/Singles/"]')] as HTMLAnchorElement[];
    return links.map((a) => {
      const row = a.closest('[id^="productRow"], .row, tr');
      // Only a dedicated number column counts as the collector number (never prices or stock).
      const numberCell = row?.querySelector('[class*="col-number" i], [class*="collector" i]');
      const number = (numberCell?.textContent ?? '').replace(/\s+/g, ' ').trim();
      return {
        href: a.getAttribute('href') ?? '',
        text: (a.textContent ?? '').replace(/\s+/g, ' ').trim(),
        rowText: (row?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
        number: /^#?[A-Za-z]{0,4}\d+[A-Za-z]?(\/[A-Za-z]{0,4}\d+)?$/.test(number) ? number : undefined,
      };
    });
  });
}

async function dismissCookieBanner(page: Page): Promise<void> {
  const accept = page.getByRole('button', { name: /accept|agree|allow all/i });
  if (await accept.isVisible().catch(() => false)) {
    await accept.click().catch(() => undefined);
  }
}

async function openNewCartAddressModal(page: Page): Promise<void> {
  const addAddress = page.getByRole('link', { name: /add address/i });
  await addAddress.waitFor({ state: 'visible', timeout: 15_000 });
  await addAddress.click();
  await page.locator('.modal.show input[name="receiverName"]').waitFor({
    state: 'visible',
    timeout: 15_000,
  });
}

async function fillAddressModal(page: Page, address: ShippingAddressInput): Promise<void> {
  const modal = page.locator('.modal.show');
  await modal.waitFor({ state: 'visible', timeout: 15_000 });

  await modal.locator('input[name="receiverName"]').fill(address.name);
  if (address.extra) {
    await modal.locator('input[name="extra"]').fill(address.extra);
  }
  await modal.locator('input[name="street"]').fill(address.street);
  await modal.locator('input[name="city"]').fill(address.city);
  await modal.locator('input[name="postCode"]').fill(address.zip);

  const countryLabel = toCardmarketCountryLabel(address.country);
  const countrySelect = modal.locator('select[name="idCountry"]');
  const optionLabels = await countrySelect.locator('option').allTextContents();
  const trimmed = optionLabels.map((o) => o.trim()).filter(Boolean);
  if (!trimmed.includes(countryLabel)) {
    throw new Error(
      `Cardmarket cannot ship this cart to "${countryLabel}" (order: ${address.country}). ` +
        `Supported destination countries in the address form: ${trimmed.join(', ')}.`
    );
  }
  await countrySelect.selectOption({ label: countryLabel });

  const save = modal.getByRole('button', { name: /save|add|confirm|apply/i }).first();
  if (await save.isVisible().catch(() => false)) {
    await save.click();
  } else {
    await modal.locator('button[type="submit"]').first().click();
  }
  await page.waitForTimeout(800);
  await modal.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
}

async function selectCartShippingAddress(page: Page, address: ShippingAddressInput): Promise<void> {
  const zip = address.zip.trim();
  const name = address.name.trim();
  const streetBit = address.street.trim().slice(0, 24);

  const candidates = page.locator('tr, li, label, .card, .list-group-item').filter({
    hasText: name,
  });

  let row = candidates.filter({ hasText: zip }).first();
  if (!(await row.isVisible().catch(() => false)) && streetBit) {
    row = candidates.filter({ hasText: streetBit }).first();
  }
  if (!(await row.isVisible().catch(() => false))) {
    row = candidates.first();
  }

  const selectBtn = row.getByRole('button', { name: /^select$/i });
  if (await selectBtn.isVisible().catch(() => false)) {
    await selectBtn.click();
    await page.waitForTimeout(600);
    return;
  }

  throw new Error(
    `Could not select shipping address for "${name}, ${zip}". Pick the correct row on Cardmarket cart manually.`
  );
}

async function readCartSummary(page: Page, url: string): Promise<CartSummary> {
  const empty = page.getByText('Your shopping cart is empty', { exact: false });
  if (await empty.isVisible().catch(() => false)) {
    return { itemCount: 0, totalLabel: null, url };
  }
  const overview = page.locator('h3').filter({ hasText: /Cart overview/i }).first();
  const totalLabel = (await overview.textContent())?.replace(/\s+/g, ' ').trim() ?? null;
  const singlesHeading = page.locator('h3').filter({ hasText: /Singles \(\d+\)/i }).first();
  const singlesText = (await singlesHeading.textContent()) ?? '';
  const match = singlesText.match(/\((\d+)\)/);
  const itemCount = match ? Number.parseInt(match[1]!, 10) : 1;
  return { itemCount, totalLabel, url };
}

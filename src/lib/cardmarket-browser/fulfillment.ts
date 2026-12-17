import type { Page } from 'playwright';
import type { CardmarketBrowserConfig } from './config';
import { toCardmarketCountryLabel } from './country-codes';
import {
  cardmarketArticleUrl,
  cardmarketProductSearchUrl,
  cardmarketShoppingCartUrl,
} from './links';
import { CardmarketBrowserSession, CardmarketBrowserUnavailableError } from './browser-session';
import { assertNotBotBlocked, CardmarketBotCheckError, gotoCardmarket } from './bot-guard';
import {
  addCheapestListingMatchingRules,
  addListingFromSeller,
  findCheapestListingMatchingRules,
  scrapeEligibleListings,
  scrapeProductListings,
} from './listings';
import {
  cardmarketLanguageName,
  listingMatchesRules,
  withListingFilters,
  type SellerRules,
} from './seller-rules';
import {
  PRODUCT_URL_HINT,
  cardmarketSearchQuery,
  parseProductHref,
  pickProductCandidate,
  sameCollectorNumber,
  wantedCollectorNumber,
  type ProductCandidate,
  type ProductMatch,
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
import { addressAlreadyApplied, onAddressChooser } from './address-applied';
import { resolveShipToForCardmarket } from './ship-to';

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
/** How many product pages are opened to compare the collector number before giving up. */
const MAX_PRODUCT_PAGE_CHECKS = 6;

/** True when the tab is already on the first offer page of this product. */
function sameFirstListingPage(currentUrl: string, targetUrl: string): boolean {
  try {
    const current = new URL(currentUrl);
    const target = new URL(targetUrl);
    if (current.origin !== target.origin || current.pathname !== target.pathname) return false;
    const site = current.searchParams.get('site');
    return site == null || site === '1';
  } catch {
    return false;
  }
}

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
      // A page that is already on Cardmarket is read where it is. Loading the homepage on top of
      // a cart that is already open is what trips the security check, and the cart is left behind.
      const here = page.url();
      const onCardmarket = /https?:\/\/([a-z0-9-]+\.)?cardmarket\.com\//i.test(here);
      if (options.navigate && !options.readOnly && !onCardmarket) {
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
        (await userBlock.textContent({ timeout: 400 }).catch(() => null))?.split('(')[0]?.trim() ||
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
    const { productUrl, matchedBy } = await this.openPrinting(page, wanted, game);
    const pick = await addCheapestListingMatchingRules(page, this.config.sellerRules);
    return { productUrl, matchedBy, selectedListing: toSelectedListing(pick) };
  }

  /**
   * Dry run of addPrinting: finds the printing and the listing that would be bought, but puts
   * nothing in the cart (`npm run cardmarket:dry-run`).
   */
  async previewPrinting(
    wanted: WantedPrinting & { productUrl?: string | null },
    game = 'Magic'
  ): Promise<{ productUrl: string; matchedBy: ProductMatchedBy | 'admin-url'; selectedListing: SelectedListing }> {
    const page = await this.session.getPage();
    const { productUrl, matchedBy } = await this.openPrinting(page, wanted, game);
    const pick = await findCheapestListingMatchingRules(page, this.config.sellerRules);
    return { productUrl, matchedBy, selectedListing: toSelectedListing(pick) };
  }

  /**
   * Open the printing and read the offers that match the seller rules. Nothing is added.
   * `extraEur` is how far above the cheapest offer a listing can still be worth it (shared shipping).
   */
  async listPrintingOffers(
    wanted: WantedPrinting & { productUrl?: string | null },
    game = 'Magic',
    extraEur = 0,
    language?: string | null
  ): Promise<{
    productUrl: string;
    matchedBy: ProductMatchedBy | 'admin-url';
    listings: ParsedListing[];
  }> {
    const page = await this.session.getPage();
    const rules = this.rulesFor(language);
    const opened = await this.openPrinting(page, wanted, game, rules);
    const listings = (await scrapeEligibleListings(page, rules, extraEur)).filter((l) =>
      listingMatchesRules(l, rules)
    );
    return { ...opened, listings };
  }

  /** Re-read a product page that was already matched. Nothing is added. */
  async reloadPrintingOffers(
    productUrl: string,
    extraEur = 0,
    language?: string | null
  ): Promise<ParsedListing[]> {
    const page = await this.session.getPage();
    const rules = this.rulesFor(language);
    await this.openListingPage(page, productUrl, rules);
    return (await scrapeEligibleListings(page, rules, extraEur)).filter((l) =>
      listingMatchesRules(l, rules)
    );
  }

  /**
   * Add one offer that was already chosen. The row is checked again at the click:
   * same seller, price still at or under the confirmed price.
   */
  async addPlannedListing(
    productUrl: string,
    chosen: ParsedListing,
    language?: string | null,
    copies = 1
  ): Promise<ParsedListing & { copiesAdded: number }> {
    const page = await this.session.getPage();
    const rules = this.rulesFor(language);
    await this.openListingPage(page, productUrl, rules);
    return addListingFromSeller(page, rules, chosen, copies);
  }

  /**
   * Open the filtered product page. Skip the load when that first listing page is already open,
   * so a card is not fetched three times before it is added.
   */
  private async openListingPage(page: Page, productUrl: string, rules: SellerRules): Promise<void> {
    const target = withListingFilters(productUrl, rules);
    if (sameFirstListingPage(page.url(), target)) return;
    await gotoCardmarket(page, target);
    await dismissCookieBanner(page);
  }

  /** Seller rules for one pack card: same country, sales and condition, language from that card. */
  private rulesFor(language: string | null | undefined): SellerRules {
    return { ...this.config.sellerRules, languages: [cardmarketLanguageName(language)] };
  }

  /**
   * Leave the tab on the product page of the wanted printing (with the seller filters applied).
   * The search result is matched on name + set; the collector number is confirmed either from the
   * result itself or from the product page ("Number"), trying sister sets when it differs.
   */
  private async openPrinting(
    page: Page,
    wanted: WantedPrinting & { productUrl?: string | null },
    game: string,
    rules: SellerRules = this.config.sellerRules
  ): Promise<{ productUrl: string; matchedBy: ProductMatchedBy | 'admin-url' }> {
    const open = async (productUrl: string): Promise<void> => {
      await gotoCardmarket(page, withListingFilters(productUrl, rules));
      await dismissCookieBanner(page);
    };

    if (wanted.productUrl) {
      await open(wanted.productUrl);
      return { productUrl: wanted.productUrl, matchedBy: 'admin-url' };
    }

    const match = await this.searchPrinting(page, wanted, game);
    const number = wantedCollectorNumber(wanted);

    let toCheck: ProductCandidate[];
    let failure: string;
    if (match.ok) {
      const productUrl = absoluteCardmarketUrl(match.candidate.href);
      await open(productUrl);
      if (match.numberConfirmed || !number) return { productUrl, matchedBy: match.matchedBy };
      const shown = (await readProductPageInfo(page)).number;
      // No number on the page: nothing to compare with, the name + set match stands.
      if (!shown || sameCollectorNumber(number, shown)) {
        return { productUrl, matchedBy: match.matchedBy };
      }
      toCheck = match.alternatives;
      failure =
        `Cardmarket lists ${productLabel(match.candidate)} with collector number #${shown}, ` +
        `but this order line is #${number}.`;
    } else if (number && match.checkOnPage.length > 0) {
      toCheck = match.checkOnPage;
      failure = match.reason.replace(` ${PRODUCT_URL_HINT}`, '');
    } else {
      throw new CardmarketProductMatchError(match.reason);
    }

    // Open the remaining candidates and compare the collector number on their product page.
    if (!number) throw new CardmarketProductMatchError(failure);
    const seen: string[] = [];
    for (const candidate of toCheck.slice(0, MAX_PRODUCT_PAGE_CHECKS)) {
      const productUrl = absoluteCardmarketUrl(candidate.href);
      await open(productUrl);
      const shown = (await readProductPageInfo(page)).number;
      if (shown && sameCollectorNumber(number, shown)) {
        return { productUrl, matchedBy: 'page-number' };
      }
      seen.push(`${productLabel(candidate)} is #${shown ?? '?'}`);
    }
    throw new CardmarketProductMatchError(
      `${failure}${seen.length > 0 ? ` Checked on Cardmarket: ${seen.join('; ')}.` : ''} ${PRODUCT_URL_HINT}`
    );
  }

  /** Search Cardmarket for the card and match the results against the order line. */
  private async searchPrinting(page: Page, wanted: WantedPrinting, game: string): Promise<ProductMatch> {
    // Search for the bare card name: Pullforge names carry version notes and numbers
    // ("Esper Sentinel (Showcase)", "Mewtwo ex - 157/128") that Cardmarket does not use.
    const query = cardmarketSearchQuery(wanted.cardName) || wanted.cardName;
    const searchUrl = cardmarketProductSearchUrl(query, { game });
    await gotoCardmarket(page, searchUrl);
    await dismissCookieBanner(page);
    const candidates = await collectProductCandidates(page, query);
    let match = pickProductCandidate(candidates, wanted);

    // Cards with many printings spread over several result pages (30 per page); look a few
    // pages further when the right card / set / number was not on the pages seen so far.
    for (
      let site = 2;
      site <= MAX_SEARCH_PAGES && !match.ok && (match.kind === 'no-set' || match.kind === 'no-name');
      site++
    ) {
      const hasNext = await page
        .locator(`a[aria-label="Next page"][href*="site=${site}"]`)
        .count()
        .catch(() => 0);
      if (hasNext === 0) break;
      const known = new Set(candidates.map((c) => c.href));
      await gotoCardmarket(page, `${searchUrl}&site=${site}`);
      const more = (
        await collectProductCandidates(page, query, 8_000).catch((error): ProductCandidate[] => {
          if (error instanceof CardmarketProductMatchError) return []; // page past the last one
          throw error;
        })
      ).filter((c) => !known.has(c.href));
      if (more.length === 0) break;
      candidates.push(...more);
      match = pickProductCandidate(candidates, wanted);
    }
    return match;
  }

  async getCartSummary(
    game = 'Magic',
    options?: { reload?: boolean; readOnly?: boolean }
  ): Promise<CartSummary> {
    const page = options?.readOnly ? await this.session.peekPage() : await this.session.getPage();
    if (!page) {
      throw new CardmarketBrowserUnavailableError('The Cardmarket Chrome has no open page.');
    }
    const url = cardmarketShoppingCartUrl({ game });
    if (
      options?.readOnly &&
      (onAddressChooser(page.url()) || !page.url().includes(`/${game}/ShoppingCart`))
    ) {
      return { itemCount: -1, totalLabel: null, url: page.url() };
    }
    // The tab is often already the cart (the last job, or the empty check). Reloading it
    // was a full Cardmarket page load for a read.
    // The address list lives under /ShoppingCart/Addresses. Reading it as the cart
    // reports "unknown" and a ready order then holds the queue forever.
    // A release of a hold reloads once: a half-drawn cart can say "empty" for a moment.
    if (
      options?.reload ||
      onAddressChooser(page.url()) ||
      !page.url().includes(`/${game}/ShoppingCart`)
    ) {
      await gotoCardmarket(page, url);
    }
    await dismissCookieBanner(page);
    // Articles replace a flashing "cart is empty" line. Wait until one of those is on the page,
    // and if it says empty, read it a second time before trusting that.
    await page
      .waitForFunction(
        () => {
          for (const el of document.querySelectorAll('div, span, p, h1, h2, h3, td, li')) {
            if (el.childElementCount > 2) continue;
            const text = (el.textContent ?? '').replace(/\s+/g, ' ');
            if (
              /your shopping cart is empty/i.test(text) ||
              /Amount of articles\s*\d+/i.test(text) ||
              /Singles\s*\(\d+\)/i.test(text)
            ) {
              return true;
            }
          }
          return false;
        },
        { timeout: 8_000 }
      )
      .catch(() => undefined);
    let summary = await readCartSummary(page, page.url());
    if (summary.itemCount === 0) {
      await page.waitForTimeout(400);
      summary = await readCartSummary(page, page.url());
    }
    return summary;
  }

  /** Read the cart that is already open. Loads it only when the tab is somewhere else. */
  async summarizeCart(game = 'Magic'): Promise<CartSummary> {
    const page = await this.session.getPage();
    if (page.url().includes(`/${game}/ShoppingCart`) && !onAddressChooser(page.url())) {
      return readCartSummary(page, page.url());
    }
    return this.getCartSummary(game);
  }

  /**
   * What the open cart page says about this order's address. Does not click.
   * `missing` means the shipping block has not rendered — that is not a different address.
   */
  async cartAddressState(address: ShippingAddressInput): Promise<'match' | 'other' | 'missing'> {
    const page = await this.session.getPage();
    if (onAddressChooser(page.url()) || (await addressModalOpen(page))) return 'other';
    const chooseVisible = await page
      .locator('button')
      .filter({ hasText: /choose shipping address/i })
      .first()
      .isVisible()
      .catch(() => false);
    if (chooseVisible) return 'other';
    const text = await shippingBlockText(page);
    if (appliedAddressMatches(text, address)) return 'match';
    if (!/shipping address/i.test(text)) return 'missing';
    return 'other';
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
    const resolved = resolveShipToForCardmarket(address);
    if (resolved.mode === 'manual') {
      throw new Error(resolved.reason);
    }
    address = resolved.mkmAddress;

    const page = await this.session.getPage();
    const cartUrl = cardmarketShoppingCartUrl({ game });
    await dismissCookieBanner(page);

    if (await addressModalOpen(page)) {
      await fillAddressModal(page, address);
    }

    // The address list is not the cart. Select (and Save, when the form is open) puts it on the order.
    if (onAddressChooser(page.url())) {
      await saveAndSelectAddress(page, address);
      await assertAddressOnCart(page, address);
      await enforceSingleTab(page);
      return;
    }

    if (!page.url().includes(`/${game}/ShoppingCart`)) {
      await gotoCardmarket(page, cartUrl);
    }

    // The empty-cart line can flash before the articles render. Wait for the address
    // control, and only then decide the cart is empty.
    const chooseButtons = page.locator('button').filter({ hasText: /choose shipping address/i });
    const chooseVisible = await chooseButtons
      .first()
      .waitFor({ state: 'visible', timeout: 12_000 })
      .then(() => true)
      .catch(() => false);
    const already = await shippingBlockText(page);
    if (
      addressAlreadyApplied({
        matches: appliedAddressMatches(already, address),
        chooseVisible,
        onChooser: onAddressChooser(page.url()),
        modalOpen: await addressModalOpen(page),
      })
    ) {
      return;
    }
    if (!chooseVisible) {
      const empty = page.getByText('Your shopping cart is empty', { exact: false });
      if (await empty.isVisible().catch(() => false)) {
        throw new Error('Cardmarket cart is empty — no listing matched seller rules or card was not found.');
      }
      throw new Error('No shipping address control on Cardmarket cart — check login session.');
    }

    // Choose is showing, so the address is not on the order yet. A saved card's text does not count.
    const count = await chooseButtons.count();
    for (let i = 0; i < count; i++) {
      const choose = chooseButtons.nth(i);
      if (!(await choose.isVisible().catch(() => false))) continue;
      await choose.click();
      const opened = await Promise.race([
        page.waitForURL(/\/ShoppingCart\/Addresses/i, { timeout: 4_000 }).then(() => true),
        page.locator('.modal.show input[name="receiverName"]').waitFor({ state: 'visible', timeout: 4_000 }).then(() => true),
        page.locator('.address-container').first().waitFor({ state: 'visible', timeout: 4_000 }).then(() => true),
      ]).catch(() => false);
      if (!opened) {
        throw new Error(
          'Choose shipping address did not open the address list, so the address was not put on the order.'
        );
      }
      await saveAndSelectAddress(page, address);
    }
    await assertAddressOnCart(page, address);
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
    if (options.resetCart === true) {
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

  // Note: no named helper functions inside evaluate() — the tsx build wraps them in a helper
  // that does not exist in the page.
  return page.evaluate((): ProductCandidate[] => {
    const links = [...document.querySelectorAll('a[href*="/Products/Singles/"]')] as HTMLAnchorElement[];
    return links.map((a) => {
      const href = a.getAttribute('href') ?? '';

      // Gallery view (the default): one tile per product with its title and the set symbol.
      const title = a.querySelector('.card-title');
      if (title) {
        const symbol = a.querySelector('.expansion-symbol');
        return {
          href,
          text: (title.textContent ?? '').replace(/\s+/g, ' ').trim(),
          expansion:
            symbol?.getAttribute('aria-label') ||
            symbol?.getAttribute('data-bs-original-title') ||
            undefined,
        };
      }

      // List view: the row counts only when it belongs to this one product.
      const row = a.closest('[id^="productRow"], tr');
      const rowProducts = row
        ? new Set(
            [...row.querySelectorAll('a[href*="/Products/Singles/"]')].map((link) =>
              link.getAttribute('href')
            )
          ).size
        : 0;
      const ownRow = rowProducts === 1 ? row : null;
      const symbol = ownRow?.querySelector('.expansion-symbol');
      // Only a dedicated number column counts as the collector number (never prices or stock).
      const numberCell = ownRow?.querySelector('[class*="col-number" i], [class*="collector" i]');
      const number = (numberCell?.textContent ?? '').replace(/\s+/g, ' ').trim();
      return {
        href,
        text: (a.textContent ?? '').replace(/\s+/g, ' ').trim(),
        expansion:
          symbol?.getAttribute('aria-label') ||
          symbol?.getAttribute('data-bs-original-title') ||
          undefined,
        rowText: ownRow ? (ownRow.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) : undefined,
        number: /^#?[A-Za-z]{0,4}\d+[A-Za-z]?(\/[A-Za-z]{0,4}\d+)?$/.test(number) ? number : undefined,
      };
    });
  });
}

/** "Number" and "Printed in" from the details list of the open product page. */
async function readProductPageInfo(
  page: Page
): Promise<{ number: string | null; expansion: string | null }> {
  const info = await page
    .evaluate((): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const dt of document.querySelectorAll('.info-list-container dt')) {
        const dd = dt.nextElementSibling;
        if (!dd || dd.tagName !== 'DD') continue;
        out[(dt.textContent ?? '').trim().toLowerCase()] = (dd.textContent ?? '')
          .replace(/\s+/g, ' ')
          .trim();
      }
      return out;
    })
    .catch((): Record<string, string> => ({}));
  return { number: info['number'] || null, expansion: info['printed in'] || null };
}

function productLabel(candidate: ProductCandidate): string {
  const parsed = parseProductHref(candidate.href);
  return parsed ? `${parsed.setSlug}/${parsed.cardSlug ?? ''}` : candidate.href;
}

async function dismissCookieBanner(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      const button = [...document.querySelectorAll('button')].find((el) =>
        /accept|agree|allow all/i.test(el.textContent ?? '')
      );
      if (button instanceof HTMLButtonElement) button.click();
    })
    .catch(() => undefined);
}

async function openNewCartAddressModal(page: Page): Promise<void> {
  const addAddress = page.getByRole('link', { name: /add address/i });
  await addAddress.waitFor({ state: 'visible', timeout: 4_000 });
  await addAddress.click();
  await page.locator('.modal.show input[name="receiverName"]').waitFor({
    state: 'visible',
    timeout: 15_000,
  });
}

async function fillAddressModal(page: Page, address: ShippingAddressInput): Promise<void> {
  const modal = page.locator('.modal.show');
  await modal.waitFor({ state: 'visible', timeout: 15_000 });

  // force: the open dialog's fields overlap, so a normal click-to-focus is intercepted and times out.
  await modal.locator('input[name="receiverName"]').fill(address.name, { force: true });
  if (address.extra) {
    await modal.locator('input[name="extra"]').fill(address.extra, { force: true });
  }
  await modal.locator('input[name="street"]').fill(address.street, { force: true });
  await modal.locator('input[name="city"]').fill(address.city, { force: true });
  await modal.locator('input[name="postCode"]').fill(address.zip, { force: true });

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

  // Only the Save control. A broader match can hit Add and leave the form unsaved,
  // so the address never gets onto the order. force: the dialog fields overlap the button.
  const save = modal
    .locator('button, input[type="submit"]')
    .filter({ hasText: /^\s*save\s*$/i })
    .or(modal.locator('input[type="submit"][value="Save" i]'))
    .or(modal.locator('[name="save"]'));
  const saveButton = save.first();
  if ((await saveButton.count()) === 0) {
    throw new Error('The address form has no Save button, so it was not added to the order.');
  }
  // Submit the form through the Save button. A bare click can miss it and leave the window open.
  const submitted = await saveButton
    .evaluate((node) => {
      const el = node as HTMLElement;
      const form = el.closest('form');
      if (!(form instanceof HTMLFormElement) || typeof form.requestSubmit !== 'function') return false;
      if (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) {
        form.requestSubmit(el);
        return true;
      }
      form.requestSubmit();
      return true;
    })
    .catch(() => false);
  if (!submitted) await saveButton.click({ force: true });
  const closedQuick = await modal
    .waitFor({ state: 'hidden', timeout: 2_500 })
    .then(() => true)
    .catch(() => false);
  if (!closedQuick && !submitted) {
    const form = modal.locator('form').first();
    if ((await form.count()) > 0) {
      await form
        .evaluate((node) => {
          const el = node as HTMLFormElement;
          if (typeof el.requestSubmit === 'function') el.requestSubmit();
        })
        .catch(() => undefined);
    }
  }

  const closed =
    closedQuick ||
    (await modal
      .waitFor({ state: 'hidden', timeout: 15_000 })
      .then(() => true)
      .catch(() => false));
  if (!closed) {
    const problems = (
      await modal.locator('.invalid-feedback, .alert-danger, .error').allTextContents()
    )
      .map((t) => t.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const native = await modal
      .evaluate((node) => {
        const out: string[] = [];
        for (const el of node.querySelectorAll('input, select, textarea')) {
          const field = el as HTMLInputElement;
          if (field.validationMessage) out.push(`${field.name}: ${field.validationMessage}`);
        }
        return out;
      })
      .catch(() => []);
    const detail = [...problems, ...native];
    throw new Error(
      detail.length > 0
        ? `Address was not saved: ${detail.join(' ')}`
        : 'Address was not saved. The Save button left the address window open, so it is not on the order.'
    );
  }
}

function normAddress(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The whole saved card, not a shared postcode. "Gordon" must not match "gordon klaus". */
function containerMatchesOrder(text: string, address: ShippingAddressInput): boolean {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const first = normAddress(lines[0] ?? '');
  const blob = normAddress(text);
  return (
    first === normAddress(address.name) &&
    blob.includes(normAddress(address.street)) &&
    blob.includes(normAddress(address.zip)) &&
    blob.includes(normAddress(address.city))
  );
}

async function exactAddressIndex(page: Page, address: ShippingAddressInput): Promise<number> {
  const texts = await page.locator('.address-container').allInnerTexts();
  return texts.findIndex((text) => containerMatchesOrder(text, address));
}

async function savedAddressIsListed(page: Page, address: ShippingAddressInput): Promise<boolean> {
  return (await exactAddressIndex(page, address)) >= 0;
}

/** The address currently attached to the order, not one that is only stored in the address book. */
function appliedShippingText(text: string): string {
  const flat = text.replace(/[ \t]+/g, ' ');
  const lower = flat.toLowerCase();
  const start = lower.lastIndexOf('shipping address');
  if (start < 0) return '';
  const rest = flat.slice(start, start + 600);
  const end = rest.toLowerCase().indexOf('cart overview');
  return end > 0 ? rest.slice(0, end) : rest;
}

function appliedAddressMatches(text: string, address: ShippingAddressInput): boolean {
  const lines = appliedShippingText(text)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && normAddress(line) !== 'shipping address');
  const blob = normAddress(lines.join(' '));
  // The name is its own line. It is not always the first line (a Change button can sit above it).
  // A line equal to the order name does not match a longer name such as "gordon klaus".
  const name = normAddress(address.name);
  return (
    lines.some((line) => normAddress(line) === name) &&
    blob.includes(normAddress(address.street)) &&
    blob.includes(normAddress(address.zip)) &&
    blob.includes(normAddress(address.city))
  );
}

async function assertAddressOnCart(page: Page, address: ShippingAddressInput): Promise<void> {
  if (onAddressChooser(page.url())) {
    throw new Error('The address list is still open. Select was not pressed, so the address is not on the order.');
  }
  if (await addressModalOpen(page)) {
    throw new Error('The address window is still open. Save was not pressed, so the address is not on the order.');
  }
  const chooseVisible = await page
    .locator('button')
    .filter({ hasText: /choose shipping address/i })
    .first()
    .isVisible()
    .catch(() => false);
  if (chooseVisible) {
    throw new Error('Choose shipping address is still on the cart, so the address was not saved onto the order.');
  }
  const text = await shippingBlockText(page);
  if (!appliedAddressMatches(text, address)) {
    throw new Error(
      `The cart shipping address is not the order address (${address.name}, ${address.street}, ${address.zip} ${address.city}).`
    );
  }
}

async function addressModalOpen(page: Page): Promise<boolean> {
  return page.locator('.modal.show input[name="receiverName"]').isVisible().catch(() => false);
}

async function saveAndSelectAddress(page: Page, address: ShippingAddressInput): Promise<void> {
  if ((await addressModalOpen(page)) || !(await savedAddressIsListed(page, address))) {
    if (!(await addressModalOpen(page))) await openNewCartAddressModal(page);
    await fillAddressModal(page, address);
  }
  await selectCartShippingAddress(page, address);
}

async function selectCartShippingAddress(page: Page, address: ShippingAddressInput): Promise<void> {
  const openModal = page.locator('.modal.show, #modal.show');
  if (await openModal.isVisible().catch(() => false)) {
    throw new Error('The address window is still open, so the address was not saved onto the order.');
  }

  // On the address list, the saved card's text is not the address on the order. Select puts it there.
  if (!onAddressChooser(page.url())) {
    const body = await shippingBlockText(page);
    if (appliedAddressMatches(body, address)) return;
  }

  const index = await exactAddressIndex(page, address);
  if (index < 0) {
    throw new Error(
      `No saved address matches this order exactly (${address.name}, ${address.street}, ${address.zip} ${address.city}).`
    );
  }

  // Select may sit beside the address card, not inside it. Widen only as far as the row
  // that still contains this one card, so a neighbour's Select is never pressed.
  // Edit and Delete are not Select. Same label rule as isAddressSelectLabel.
  const card = page.locator('.address-container').nth(index);
  const pressed = await card.evaluate((node) => {
    let scope: Element = node;
    for (let depth = 0; depth < 6; depth++) {
      const parent = scope.parentElement;
      if (!parent) break;
      if (parent.querySelectorAll('.address-container').length > 1) break;
      scope = parent;
    }
    const controls = scope.querySelectorAll('button, a, input[type="submit"], input[type="button"]');
    let target: Element | null = null;
    for (let i = 0; i < controls.length; i++) {
      const el = controls[i];
      if (!el) continue;
      const aria = el.getAttribute('aria-label') || '';
      const value = el instanceof HTMLInputElement ? el.value : '';
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const label = (aria || value || text).replace(/\s+/g, ' ').trim();
      if (/^(select|auswählen)$/i.test(label)) {
        target = el;
        break;
      }
    }
    if (!target) {
      const forms = scope.querySelectorAll('form');
      for (let i = 0; i < forms.length; i++) {
        const form = forms[i];
        if (!(form instanceof HTMLFormElement)) continue;
        const action = form.getAttribute('action') || '';
        if (/delete/i.test(action)) continue;
        if (!/ChangeShippingAddress|ShippingAddress/i.test(action)) continue;
        if (typeof form.requestSubmit === 'function') form.requestSubmit();
        else form.submit();
        return 'pressed';
      }
      return 'missing';
    }
    const owner = target.closest('form');
    if (owner instanceof HTMLFormElement && typeof owner.requestSubmit === 'function') {
      if (target instanceof HTMLButtonElement || target instanceof HTMLInputElement) owner.requestSubmit(target);
      else owner.requestSubmit();
      return 'pressed';
    }
    if (target instanceof HTMLElement) target.click();
    return 'pressed';
  });
  if (pressed !== 'pressed') {
    throw new Error(
      'The matching address could not be selected, and Choose shipping address is still on the cart.'
    );
  }
  await page
    .waitForURL((url) => !/\/ShoppingCart\/Addresses/i.test(url.toString()), { timeout: 8_000 })
    .catch(() => undefined);
  if (onAddressChooser(page.url())) {
    throw new Error('Select did not put the address on the order. The address list is still open.');
  }
}

/**
 * Cart facts from small elements. Reading the whole page as innerText lays out every card
 * image and was the slow part of each cart check.
 */
async function readVisibleCart(page: Page): Promise<{
  itemCount: number;
  totalLabel: string | null;
  shippingText: string;
}> {
  return page
    .evaluate(() => {
      // No nested functions in here. The runner rewrites them, and the page then throws.
      let articles: string | null = null;
      let singles: string | null = null;
      let empty = false;
      let overview: string | null = null;
      for (const el of document.querySelectorAll('h1, h2, h3, h4, div, span, p, td, li')) {
        if (el.childElementCount > 3) continue;
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!text || text.length > 180) continue;
        if (!articles) {
          const match = text.match(/Amount of articles\s*(\d+)/i);
          if (match) articles = match[1]!;
        }
        if (!singles) {
          const match = text.match(/Singles\s*\((\d+)\)/i);
          if (match && text.length < 40) singles = match[1]!;
        }
        if (/your shopping cart is empty/i.test(text)) empty = true;
        if (!overview && /^cart overview/i.test(text)) overview = text;
      }
      let heading: Element | null = null;
      for (const el of document.querySelectorAll('h1, h2, h3, h4, h5, div, span, legend')) {
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text.length < 40 && /^shipping address$/i.test(text)) {
          heading = el;
          break;
        }
      }
      let shippingText = '';
      if (heading) {
        let box: Element | null = heading;
        for (let depth = 0; depth < 6 && box; depth++) {
          const block = (box as HTMLElement).innerText ?? '';
          if (/cart overview/i.test(block) && block.length < 2500) {
            shippingText = block;
            break;
          }
          box = box.parentElement;
        }
        if (!shippingText) {
          shippingText = ((heading.parentElement as HTMLElement | null)?.innerText ?? '').slice(0, 1200);
        }
      }
      const parsed = articles ?? singles;
      // Articles win over a leftover empty line. Unknown stays -1 — never assume 1.
      const itemCount = parsed != null ? Number.parseInt(parsed, 10) : empty ? 0 : -1;
      return { itemCount, totalLabel: overview, shippingText };
    })
    .catch(() => ({ itemCount: -1, totalLabel: null, shippingText: '' }));
}

async function shippingBlockText(page: Page): Promise<string> {
  return (await readVisibleCart(page)).shippingText;
}

async function readCartSummary(page: Page, url: string): Promise<CartSummary> {
  const facts = await readVisibleCart(page);
  return { itemCount: facts.itemCount, totalLabel: facts.totalLabel, url };
}

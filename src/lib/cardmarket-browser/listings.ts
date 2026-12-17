import type { Locator, Page } from 'playwright';
import { copiesLanded, copiesToAsk, isProductCopyLimit, parseAddReply, parseHeaderCartCount } from '../cardmarket-queue-state';
import { CardmarketBotCheckError, gotoCardmarket } from './bot-guard';
import {
  CARDMARKET_GERMANY_COUNTRY_INPUT,
  listingMatchesRules,
  parseConditionFromRow,
  parseItemLocation,
  parseLanguageFromTooltips,
  parsePriceEur,
  parseSalesFromTooltip,
  pickCheapestMatchingListing,
  sellerKey,
  type ParsedListing,
  type SellerRules,
} from './seller-rules';

type RawRow = {
  seller: string | null;
  tooltips: string[];
  conditionBadge: string | null;
  priceLabel: string | null;
  buyable: boolean;
  rowIndex: number;
};

export async function applySellerCountryFilters(page: Page, rules: SellerRules): Promise<void> {
  const wantsGermany = rules.sellerCountries.some((c) => c.toLowerCase() === 'germany');
  if (!wantsGermany) return;

  // The product URL already asks for German sellers. Each row is still checked, so a filter
  // the page ignores cannot let a wrong listing through.
  try {
    if (new URL(page.url()).searchParams.get('sellerCountry') === '7') return;
  } catch {
    /* not a product URL; click the filter below */
  }

  const preset = page.locator(`input[name="${CARDMARKET_GERMANY_COUNTRY_INPUT}"]`).first();
  if ((await preset.count()) > 0 && (await preset.isChecked().catch(() => false))) return;

  const base = page.url().split('#')[0]!;
  const filterUrl = `${base}#articleFilterSellerLocation`;
  if (!page.url().includes('#articleFilterSellerLocation')) {
    await page.goto(filterUrl, { waitUntil: 'domcontentloaded' });
  }

  const sellerLocationTab = page.locator('a[href="#articleFilterSellerLocation"]').first();
  await sellerLocationTab.waitFor({ state: 'visible', timeout: 15_000 });
  await sellerLocationTab.click();
  await page.waitForTimeout(400);

  const checkbox = page.locator(`input[name="${CARDMARKET_GERMANY_COUNTRY_INPUT}"]`);
  await checkbox.waitFor({ state: 'attached', timeout: 15_000 });
  if (!(await checkbox.isChecked())) {
    const germanyLabel = page.getByLabel('Germany', { exact: true });
    const labelVisible = await germanyLabel.isVisible().catch(() => false);
    if (labelVisible) {
      await germanyLabel.click();
    } else {
      await page.evaluate((name) => {
        const input = document.querySelector(`input[name="${name}"]`) as HTMLInputElement | null;
        if (!input || input.checked) return;
        input.checked = true;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, CARDMARKET_GERMANY_COUNTRY_INPUT);
    }
    if (!(await checkbox.isChecked())) {
      await checkbox.check({ force: true });
    }
  }

  const apply = page.locator('input[type="submit"][name="apply"][value="Filter"]');
  await apply.click();
  await page.waitForTimeout(1200);
}

export async function scrapeProductListings(page: Page): Promise<ParsedListing[]> {
  const raw = await page.evaluate((): RawRow[] => {
    return [...document.querySelectorAll('.article-row')].map((row, rowIndex) => {
      const tooltips = [...row.querySelectorAll('[data-bs-original-title], [title]')]
        .map((el) => el.getAttribute('data-bs-original-title') || el.getAttribute('title'))
        .filter((t): t is string => Boolean(t));
      const seller =
        row.querySelector('a[href*="/Users/"]')?.textContent?.trim() ?? null;
      const btn = row.querySelector('button[aria-label="Put in shopping cart"]');
      const bold = row.querySelector('.price-container .fw-bold');
      const priceLabel =
        bold?.textContent?.trim() ||
        row.querySelector('.price-container')?.textContent?.trim() ||
        row.querySelector('.col-offer .price')?.textContent?.trim() ||
        null;
      const buyable = Boolean(btn && !(btn as HTMLButtonElement).disabled);
      const conditionBadge =
        row.querySelector('.article-condition')?.textContent?.trim() ?? null;
      return { seller, tooltips, conditionBadge, priceLabel, buyable, rowIndex };
    });
  });

  return raw.map((row) => {
    const salesTooltip = row.tooltips.find((t) => /Sales/i.test(t));
    return {
      seller: row.seller,
      itemLocation: parseItemLocation(row.tooltips),
      salesCount: parseSalesFromTooltip(salesTooltip),
      priceEur: parsePriceEur(row.priceLabel),
      priceLabel: row.priceLabel,
      buyable: row.buyable,
      rowIndex: row.rowIndex,
      condition: parseConditionFromRow(row.conditionBadge, row.tooltips),
      language: parseLanguageFromTooltips(row.tooltips),
    };
  });
}

/** The listing that would be bought on the open product page. Reads only — nothing is put in the cart. */
export async function findCheapestListingMatchingRules(
  page: Page,
  rules: SellerRules
): Promise<ParsedListing> {
  await applySellerCountryFilters(page, rules);
  const listings = await scrapeProductListings(page);
  const pick = pickCheapestMatchingListing(listings, rules);
  if (!pick) {
    const ruleText = [
      `countries: ${rules.sellerCountries.join(', ')}`,
      `min sales: ${rules.minSellerSales}`,
      rules.minCondition ? `min condition: ${rules.minCondition}` : null,
      rules.languages?.length ? `languages: ${rules.languages.join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('; ');
    throw new Error(
      `No buyable listing matches the seller rules (${ruleText}); ${listings.length} listing(s) on the page.`
    );
  }
  return pick;
}

const MAX_LISTING_PAGES = 4;

function listingPageUrl(currentUrl: string, href: string | null): string | null {
  if (!href || href === '#') return null;
  try {
    return new URL(href, currentUrl).toString();
  } catch {
    return null;
  }
}

/**
 * Every offer still worth considering. Pages after the first are read only while they can
 * beat the cheapest eligible offer by less than `extraEur` (the most a shared seller can save).
 */
export async function scrapeEligibleListings(
  page: Page,
  rules: SellerRules,
  extraEur: number
): Promise<ParsedListing[]> {
  await applySellerCountryFilters(page, rules);
  const collected: ParsedListing[] = [];
  let floor = Number.POSITIVE_INFINITY;

  for (let site = 1; site <= MAX_LISTING_PAGES; site++) {
    if (site > 1) {
      const href = await page
        .locator('a[aria-label="Next page"]')
        .first()
        .getAttribute('href')
        .catch(() => null);
      const next = listingPageUrl(page.url(), href);
      if (!next || next === page.url()) break;
      await gotoCardmarket(page, next);
    }

    if (site === 1) {
      await page.locator('.article-row').first().waitFor({ state: 'attached', timeout: 8_000 }).catch(() => undefined);
    }
    const rows = await scrapeProductListings(page);
    collected.push(...rows);
    for (const row of rows) {
      if (listingMatchesRules(row, rules) && row.priceEur != null && row.priceEur < floor) {
        floor = row.priceEur;
      }
    }
    // Offers are cheapest first. A later page cannot undercut this page, so once an eligible
    // offer is in hand and this page already reaches past the shipping margin, stop.
    const pageMax = rows.reduce(
      (max, row) => (row.priceEur != null && row.priceEur > max ? row.priceEur : max),
      0
    );
    if (Number.isFinite(floor) && (extraEur <= 0 || pageMax > floor + extraEur + 0.001)) break;
    const href = await page
      .locator('a[aria-label="Next page"]')
      .first()
      .getAttribute('href')
      .catch(() => null);
    if (!listingPageUrl(page.url(), href)) break;
  }

  return collected;
}

/**
 * Put one already-chosen offer in the cart. The row is read again at the moment of the click:
 * the seller must match, and the price must still be at or under the confirmed price.
 */
export async function addListingFromSeller(
  page: Page,
  rules: SellerRules,
  chosen: ParsedListing,
  copies = 1
): Promise<ParsedListing & { copiesAdded: number }> {
  const wantedSeller = sellerKey(chosen.seller);
  const ceiling = (chosen.priceEur ?? Number.POSITIVE_INFINITY) + 0.02;
  if (!wantedSeller || !Number.isFinite(ceiling)) {
    throw new Error('The chosen offer has no seller or price.');
  }

  // The offer was taken from the first page. If that row is gone, it was bought or pulled.
  // Walking later pages for a missing row is what made a sold-out seller cost half a minute.
  for (let site = 1; site <= 1; site++) {
    if (site > 1) {
      const href = await page
        .locator('a[aria-label="Next page"]')
        .first()
        .getAttribute('href')
        .catch(() => null);
      const next = listingPageUrl(page.url(), href);
      if (!next || next === page.url()) break;
      await gotoCardmarket(page, next);
    }

    const rows = await scrapeProductListings(page);
    const mine = rows
      .filter((row) => sellerKey(row.seller) === wantedSeller && listingMatchesRules(row, rules))
      .sort((a, b) => (a.priceEur ?? Number.POSITIVE_INFINITY) - (b.priceEur ?? Number.POSITIVE_INFINITY));
    const match = mine[0];
    if (!match || (match.priceEur ?? Number.POSITIVE_INFINITY) > ceiling) break;

    const row = page.locator('.article-row').nth(match.rowIndex);
    const sellerText = (await row.locator('a[href*="/Users/"]').first().textContent())?.trim() ?? '';
    if (sellerKey(sellerText) !== wantedSeller) {
      throw new Error(`Refusing to click: that row is ${sellerText || 'unknown'}, not ${chosen.seller}.`);
    }
    const priceText = (await row.locator('.price-container .fw-bold').first().textContent())?.trim() ?? '';
    const price = parsePriceEur(priceText);
    if (price == null || price > ceiling) {
      throw new Error(
        `Refusing to buy ${chosen.seller} at ${priceText || 'an unknown price'}. The confirmed price was ${chosen.priceLabel}.`
      );
    }

    const { enforceSingleTab } = await import('./single-tab');
    const seen = await submitRowAdd(page, row, copies);
    await enforceSingleTab(page);
    return {
      ...match,
      priceEur: price,
      priceLabel: priceText || match.priceLabel,
      copiesAdded: seen,
    };
  }

  throw new Error(
    `${chosen.seller} at ${chosen.priceLabel} is no longer available at that price. Not buying a more expensive copy.`
  );
}

export async function addCheapestListingMatchingRules(
  page: Page,
  rules: SellerRules
): Promise<ParsedListing> {
  const pick = await findCheapestListingMatchingRules(page, rules);

  const { enforceSingleTab } = await import('./single-tab');
  const row = page.locator('.article-row').nth(pick.rowIndex);
  await submitRowAdd(page, row, 1);
  await enforceSingleTab(page);
  return pick;
}

type RowAddFacts = { articleId: string; stock: number; hasToken: boolean };

/** Article id, available copies, and whether the page has the session token. No nested functions. */
async function readRowAddFacts(row: Locator): Promise<RowAddFacts> {
  return row.evaluate((node) => {
    const btn = node.querySelector('button[aria-label="Put in shopping cart"]');
    const articleId = btn ? btn.getAttribute('data-id-amount') || '' : '';
    let stock = -1;
    const countEl = node.querySelector('.amount-container .item-count');
    const countText = countEl ? countEl.textContent || '' : '';
    const countMatch = countText.match(/\d+/);
    if (countMatch) stock = Number.parseInt(countMatch[0], 10);
    const select = node.querySelector('select[name^="amount"]');
    if (select) {
      const options = select.querySelectorAll('option');
      for (let i = 0; i < options.length; i++) {
        const option = options[i];
        const value = option ? Number.parseInt(option.getAttribute('value') || option.textContent || '', 10) : NaN;
        if (Number.isFinite(value) && value > stock) stock = value;
      }
    }
    const amountInput = node.querySelector('input[name^="amount"], input[type="number"]');
    if (amountInput) {
      const max = Number.parseInt(amountInput.getAttribute('max') || '', 10);
      if (Number.isFinite(max) && max > stock) stock = max;
    }
    const tokenInput = document.querySelector('input[name="__cmtkn"]');
    const hasToken = tokenInput instanceof HTMLInputElement && tokenInput.value.length > 0;
    return { articleId, stock, hasToken };
  });
}

/**
 * The same request the Put in shopping cart button sends, from inside the logged-in page.
 * Several copies of one article go in a single amount map. The session cookie stays in Chrome.
 */
async function postRowQuantity(
  page: Page,
  articleId: string,
  quantity: number
): Promise<{ status: number; body: string }> {
  return page.evaluate(
    async (input) => {
      const tokenInput = document.querySelector('input[name="__cmtkn"]');
      const token = tokenInput instanceof HTMLInputElement ? tokenInput.value : '';
      const rawParts = location.pathname.split('/');
      const parts: string[] = [];
      for (let i = 0; i < rawParts.length; i++) {
        const part = rawParts[i];
        if (part) parts.push(part);
      }
      const language = parts[0] || 'en';
      const game = parts[1] || 'Magic';
      const actionUrl =
        '/' + language + '/' + game + '/AjaxAction/ShoppingCart_Add_AddArticlesFromProductPage';
      const idArticle: Record<string, string> = {};
      const amount: Record<string, number> = {};
      idArticle[input.articleId] = input.articleId;
      amount[input.articleId] = input.quantity;
      const form = new FormData();
      form.set('__cmtkn', token);
      form.set('idArticle', JSON.stringify(idArticle));
      form.set('amount', JSON.stringify(amount));
      const response = await fetch(actionUrl, {
        method: 'POST',
        body: form,
        credentials: 'include',
        headers: { Accept: 'application/xml,text/xml,*/*' },
      });
      const body = await response.text();
      return { status: response.status, body };
    },
    { articleId, quantity }
  );
}

function throwIfAddRefused(body: string): void {
  const reply = parseAddReply(body);
  if (reply.verdict === 'error') {
    throw new Error(reply.message || 'Cardmarket refused to add the card.');
  }
}

function throwIfChallenge(status: number, body: string): void {
  if (status === 403 || status === 503 || /just a moment|cf-chl|challenge-platform|cf-browser-verification/i.test(body)) {
    throw new CardmarketBotCheckError();
  }
}

/**
 * Add this row. Prefer one in-page request with the quantity set. Fall back to the button
 * when the row has no article id or the page has no token. A refused reply is thrown.
 * generalOK returns the quantity Cardmarket accepted. The cart page still decides the order.
 */
async function submitRowAdd(page: Page, row: Locator, copies: number): Promise<number> {
  const facts = await readRowAddFacts(row);
  const stock = facts.stock > 0 ? facts.stock : null;
  const quantity = copiesToAsk(copies, stock);
  if (facts.articleId && facts.hasToken) {
    const posted = await postRowQuantity(page, facts.articleId, quantity);
    throwIfChallenge(posted.status, posted.body);
    throwIfAddRefused(posted.body);
    const reply = parseAddReply(posted.body);
    if (reply.verdict === 'ok') return quantity;
  } else {
    await fillHiddenAmount(row, facts.articleId, quantity);
    const before = await headerCartCount(page);
    const responsePromise = page.waitForResponse(
      (response) => response.url().includes('ShoppingCart_Add_AddArticlesFromProductPage'),
      { timeout: 8_000 }
    );
    await row.locator('button[aria-label="Put in shopping cart"]:not([disabled])').click();
    const response = await responsePromise.catch(() => null);
    if (response) {
      const body = await response.text().catch(() => '');
      throwIfChallenge(response.status(), body);
      throwIfAddRefused(body);
    }
    const limit = page.locator('.alert-danger').first();
    const limitText = await limit
      .waitFor({ state: 'visible', timeout: 2_000 })
      .then(() => limit.textContent())
      .catch(() => null);
    if (limitText && isProductCopyLimit(limitText)) {
      throw new Error(limitText.replace(/\s+/g, ' ').trim());
    }
    await waitForCartCountToRise(page, before);
    return copiesLanded(before, await headerCartCount(page));
  }
  return 0;
}

/** Write the quantity into the hidden amount field the button submits. No nested functions. */
async function fillHiddenAmount(row: Locator, articleId: string, quantity: number): Promise<void> {
  await row.evaluate(
    (node, input) => {
      const hidden = input.articleId
        ? node.querySelector(`input[name="amount[${input.articleId}]"]`)
        : node.querySelector('input[name^="amount["]');
      const numberInput = node.querySelector('input[type="number"]');
      const select = input.articleId
        ? node.querySelector(`select[name="amount[${input.articleId}]"]`)
        : node.querySelector('select[name^="amount"]');
      const field =
        hidden instanceof HTMLInputElement
          ? hidden
          : numberInput instanceof HTMLInputElement
            ? numberInput
            : null;
      if (select instanceof HTMLSelectElement) select.value = String(input.quantity);
      if (field) {
        field.value = String(input.quantity);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
    },
    { articleId, quantity }
  );
}

/** Number on the header cart icon. The price is ignored. -1 when the badge has no count. */
async function headerCartCount(page: Page): Promise<number> {
  const icon = page.locator('#shoppingCartIcon').first();
  const text =
    (await icon.count().catch(() => 0)) > 0
      ? await icon.textContent().catch(() => '')
      : await page.locator('a[href*="/ShoppingCart"]').first().textContent().catch(() => '');
  return parseHeaderCartCount(text ?? '');
}

/** Give the add request time to land before the tab leaves the product page. */
async function waitForCartCountToRise(page: Page, before: number): Promise<void> {
  if (before < 0) {
    await page.waitForTimeout(800);
    return;
  }
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(200);
    const now = await headerCartCount(page);
    if (now > before) return;
  }
}

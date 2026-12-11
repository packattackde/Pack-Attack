import type { Page } from 'playwright';
import {
  CARDMARKET_GERMANY_COUNTRY_INPUT,
  parseConditionFromRow,
  parseItemLocation,
  parseLanguageFromTooltips,
  parsePriceEur,
  parseSalesFromTooltip,
  pickCheapestMatchingListing,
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

  // The product URL already carries the filter (sellerCountry=7); when the page shows it as
  // ticked there is nothing to click.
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
      const priceLabel =
        row.querySelector('.btn-price')?.textContent?.trim() ??
        row.querySelector('.price-container')?.textContent?.trim() ??
        row.querySelector('.col-offer .price')?.textContent?.trim() ??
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

export async function addCheapestListingMatchingRules(
  page: Page,
  rules: SellerRules
): Promise<ParsedListing> {
  const pick = await findCheapestListingMatchingRules(page, rules);

  const { enforceSingleTab } = await import('./single-tab');
  const row = page.locator('.article-row').nth(pick.rowIndex);
  await row.locator('button[aria-label="Put in shopping cart"]:not([disabled])').click();
  await page.waitForTimeout(600);
  await enforceSingleTab(page);
  return pick;
}

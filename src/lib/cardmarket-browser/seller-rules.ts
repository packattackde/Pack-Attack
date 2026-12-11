/** Pullforge defaults for Cardmarket warehouse buying. */
export type SellerRules = {
  /** Seller item location countries (Cardmarket filter + row verification). */
  sellerCountries: string[];
  /**
   * Minimum seller completed sales shown on listings (Cardmarket tooltip: "650 Sales | …").
   * Users often call this "reviews"; MKM does not expose a separate review count on the product table.
   */
  minSellerSales: number;
  /** Worst acceptable card condition (Cardmarket scale). `null`/undefined = any condition. */
  minCondition?: CardmarketCondition | null;
  /** Accepted card languages (Cardmarket names, e.g. "English"). Empty/undefined = any language. */
  languages?: string[];
};

/** Cardmarket condition scale, best first. The index + 1 is Cardmarket's `minCondition` filter id. */
export const CARDMARKET_CONDITIONS = [
  'Mint',
  'Near Mint',
  'Excellent',
  'Good',
  'Light Played',
  'Played',
  'Poor',
] as const;
export type CardmarketCondition = (typeof CARDMARKET_CONDITIONS)[number];

const CONDITION_ABBREVIATIONS: Record<string, CardmarketCondition> = {
  MT: 'Mint',
  NM: 'Near Mint',
  EX: 'Excellent',
  GD: 'Good',
  LP: 'Light Played',
  PL: 'Played',
  PO: 'Poor',
};

/** Language names as Cardmarket shows them on listing rows. */
export const CARDMARKET_LANGUAGES = [
  'English',
  'French',
  'German',
  'Spanish',
  'Italian',
  'S-Chinese',
  'Japanese',
  'Portuguese',
  'Russian',
  'Korean',
  'T-Chinese',
] as const;

/**
 * Cardmarket `language` page-filter ids. Only languages whose id is certain are listed; for any
 * other language the page filter is skipped and the listing row check does the filtering.
 */
export const CARDMARKET_LANGUAGE_IDS: Record<string, number> = {
  English: 1,
  French: 2,
  German: 3,
  Spanish: 4,
  Italian: 5,
};

export const DEFAULT_SELLER_RULES: SellerRules = {
  sellerCountries: ['Germany'],
  minSellerSales: 100,
  minCondition: 'Near Mint',
  languages: ['English'],
};

export type ParsedListing = {
  seller: string | null;
  itemLocation: string | null;
  salesCount: number | null;
  priceEur: number | null;
  priceLabel: string | null;
  buyable: boolean;
  rowIndex: number;
  /** Condition / language as read from the listing row; null when the row did not expose them. */
  condition?: CardmarketCondition | null;
  language?: string | null;
};

/** Accepts "Near Mint", "near mint" or the badge abbreviation "NM". */
export function parseCondition(text: string | null | undefined): CardmarketCondition | null {
  if (!text) return null;
  const trimmed = text.replace(/\u00a0/g, ' ').trim();
  const byName = CARDMARKET_CONDITIONS.find((c) => c.toLowerCase() === trimmed.toLowerCase());
  if (byName) return byName;
  return CONDITION_ABBREVIATIONS[trimmed.toUpperCase()] ?? null;
}

export function parseConditionFromRow(
  badgeText: string | null | undefined,
  tooltipTexts: string[]
): CardmarketCondition | null {
  const fromBadge = parseCondition(badgeText);
  if (fromBadge) return fromBadge;
  for (const tip of tooltipTexts) {
    const hit = parseCondition(tip);
    if (hit) return hit;
  }
  return null;
}

export function parseLanguageFromTooltips(tooltipTexts: string[]): string | null {
  const known: readonly string[] = CARDMARKET_LANGUAGES;
  for (const tip of tooltipTexts) {
    const trimmed = tip.replace(/\u00a0/g, ' ').trim().toLowerCase();
    const hit = known.find((l) => l.toLowerCase() === trimmed);
    if (hit) return hit;
  }
  return null;
}

function conditionRank(condition: CardmarketCondition): number {
  return CARDMARKET_CONDITIONS.indexOf(condition);
}

/**
 * Query parameters that pre-filter a Cardmarket product page to the seller rules. The listing row
 * is still checked afterwards, so a filter the page ignores cannot let a wrong listing through
 * when the row shows its condition / language / location.
 */
export function cardmarketListingFilterParams(rules: SellerRules): Record<string, string> {
  const params: Record<string, string> = {};
  const countries = rules.sellerCountries.map((c) => c.toLowerCase());
  if (countries.length === 1 && countries[0] === 'germany') {
    params.sellerCountry = '7';
  }
  if (rules.minCondition) {
    params.minCondition = String(conditionRank(rules.minCondition) + 1);
  }
  const languageIds = (rules.languages ?? [])
    .map((l) => CARDMARKET_LANGUAGE_IDS[l])
    .filter((id): id is number => typeof id === 'number');
  if (languageIds.length > 0 && languageIds.length === (rules.languages ?? []).length) {
    params.language = languageIds.join(',');
  }
  return params;
}

export function withListingFilters(productUrl: string, rules: SellerRules): string {
  const url = new URL(productUrl);
  for (const [key, value] of Object.entries(cardmarketListingFilterParams(rules))) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

export function parseSalesFromTooltip(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = text.replace(/\u00a0/g, ' ').match(/(\d[\d.,\s]*)\s*Sales/i);
  if (!match) return null;
  const digits = match[1]!.replace(/[^\d]/g, '');
  return digits ? Number.parseInt(digits, 10) : null;
}

export function parseItemLocation(tooltipTexts: string[]): string | null {
  const hit = tooltipTexts.find((t) => t.startsWith('Item location:'));
  if (!hit) return null;
  return hit.replace('Item location:', '').trim();
}

export function parsePriceEur(label: string | null | undefined): number | null {
  if (!label) return null;
  const normalized = label.replace(/\u00a0/g, ' ').replace(/[^\d,.]/g, '').replace(',', '.');
  const value = Number.parseFloat(normalized);
  return Number.isFinite(value) ? value : null;
}

export function listingMatchesRules(listing: ParsedListing, rules: SellerRules): boolean {
  if (!listing.buyable) return false;
  const country = listing.itemLocation;
  if (country && !rules.sellerCountries.some((c) => c.toLowerCase() === country.toLowerCase())) {
    return false;
  }
  if (listing.salesCount != null && listing.salesCount < rules.minSellerSales) {
    return false;
  }
  if (listing.salesCount == null) {
    return false;
  }
  // Condition / language: reject a listing whose row shows a value outside the rules. A row that
  // does not expose the value is left to the page filter (see cardmarketListingFilterParams).
  if (
    rules.minCondition &&
    listing.condition &&
    conditionRank(listing.condition) > conditionRank(rules.minCondition)
  ) {
    return false;
  }
  if (
    rules.languages &&
    rules.languages.length > 0 &&
    listing.language &&
    !rules.languages.some((l) => l.toLowerCase() === listing.language!.toLowerCase())
  ) {
    return false;
  }
  return listing.priceEur != null;
}

export function pickCheapestMatchingListing(
  listings: ParsedListing[],
  rules: SellerRules
): ParsedListing | null {
  const eligible = listings.filter((l) => listingMatchesRules(l, rules));
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => (a.priceEur ?? Infinity) - (b.priceEur ?? Infinity));
  return eligible[0] ?? null;
}

/** Cardmarket seller country checkbox name for Germany on product filters. */
export const CARDMARKET_GERMANY_COUNTRY_INPUT = 'sellerCountry[7]';

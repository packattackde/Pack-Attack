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

const LANGUAGE_CODES: Record<string, (typeof CARDMARKET_LANGUAGES)[number]> = {
  en: 'English',
  english: 'English',
  de: 'German',
  deutsch: 'German',
  german: 'German',
  fr: 'French',
  french: 'French',
  es: 'Spanish',
  spanish: 'Spanish',
  it: 'Italian',
  italian: 'Italian',
  pt: 'Portuguese',
  portuguese: 'Portuguese',
  ja: 'Japanese',
  jp: 'Japanese',
  japanese: 'Japanese',
  ko: 'Korean',
  korean: 'Korean',
  ru: 'Russian',
  russian: 'Russian',
  zhs: 'S-Chinese',
  's-chinese': 'S-Chinese',
  zht: 'T-Chinese',
  't-chinese': 'T-Chinese',
};

/**
 * Cardmarket's language name for a pack card. Scryfall codes (`en`, `de`) and Cardmarket
 * names both work. A card with no language stored is English — that is what the packs hold today.
 */
export function cardmarketLanguageName(value: string | null | undefined): string {
  const raw = value?.trim().toLowerCase() ?? '';
  if (!raw) return 'English';
  return LANGUAGE_CODES[raw] ?? CARDMARKET_LANGUAGES.find((l) => l.toLowerCase() === raw) ?? 'English';
}

/** What a second Cardmarket seller adds to the order. One seller, one shipment. */
export const CARDMARKET_SHIPPING_PER_SELLER_EUR = 8;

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
  const raw = label.replace(/\u00a0/g, ' ').replace(/[^\d,.]/g, '');
  if (!raw) return null;
  const lastComma = raw.lastIndexOf(',');
  const lastDot = raw.lastIndexOf('.');
  let normalized = raw;
  if (lastComma !== -1 && lastDot !== -1) {
    normalized = lastComma > lastDot
      ? raw.replace(/\./g, '').replace(',', '.')
      : raw.replace(/,/g, '');
  } else if (lastComma !== -1) {
    normalized = raw.replace(',', '.');
  }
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

export function sellerKey(seller: string | null | undefined): string {
  return (seller ?? '').trim().toLowerCase();
}

type PricedOffer = { seller: string | null; priceEur: number | null };

/** Card prices plus 8 € for every distinct seller. */
export function totalWithShipping<T extends PricedOffer>(
  offers: T[],
  shippingPerSellerEur = CARDMARKET_SHIPPING_PER_SELLER_EUR
): number {
  const sellers = new Set<string>();
  let price = 0;
  for (const offer of offers) {
    if (offer.priceEur == null) return Number.POSITIVE_INFINITY;
    const key = sellerKey(offer.seller);
    if (!key) return Number.POSITIVE_INFINITY;
    price += offer.priceEur;
    sellers.add(key);
  }
  return price + shippingPerSellerEur * sellers.size;
}

function cheapestOffer<T extends PricedOffer>(offers: T[]): T {
  return offers.reduce((best, offer) =>
    (offer.priceEur ?? Number.POSITIVE_INFINITY) < (best.priceEur ?? Number.POSITIVE_INFINITY)
      ? offer
      : best
  );
}

/**
 * One offer per card. A seller can only be used for a card they actually list.
 * Shipping is charged once per seller, so one seller who has every card wins when
 * that single shipment is cheaper than buying each card at its own lowest price.
 */
export function chooseOffersIncludingShipping<T extends PricedOffer>(
  lines: T[][],
  shippingPerSellerEur = CARDMARKET_SHIPPING_PER_SELLER_EUR
): T[] {
  if (lines.some((line) => line.length === 0)) {
    throw new Error('A card has no offer that matches the seller rules.');
  }
  if (lines.length === 0) return [];
  if (lines.length === 1) return [cheapestOffer(lines[0]!)];

  const cheapest = lines.map((line) => cheapestOffer(line));
  const cap = shippingPerSellerEur * (lines.length - 1);
  const trimmed = lines.map((line, index) => {
    const floor = cheapest[index]!.priceEur ?? Number.POSITIVE_INFINITY;
    const bySeller = new Map<string, T>();
    for (const offer of line) {
      const key = sellerKey(offer.seller);
      const price = offer.priceEur;
      if (!key || price == null || price > floor + cap + 0.001) continue;
      const prev = bySeller.get(key);
      if (!prev || price < (prev.priceEur ?? Number.POSITIVE_INFINITY)) bySeller.set(key, offer);
    }
    return [...bySeller.values()].sort(
      (a, b) => (a.priceEur ?? Number.POSITIVE_INFINITY) - (b.priceEur ?? Number.POSITIVE_INFINITY)
    );
  });

  let best = cheapest.slice();
  let bestCost = totalWithShipping(best, shippingPerSellerEur);

  const walk = (index: number, chosen: T[], sellers: Set<string>, priceSum: number): void => {
    if (index === trimmed.length) {
      const cost = priceSum + shippingPerSellerEur * sellers.size;
      if (cost < bestCost - 0.0001) {
        bestCost = cost;
        best = chosen.slice();
      }
      return;
    }
    let laterMin = 0;
    for (let j = index; j < trimmed.length; j++) {
      laterMin += trimmed[j]![0]?.priceEur ?? Number.POSITIVE_INFINITY;
    }
    const shippingFloor = shippingPerSellerEur * Math.max(sellers.size, 1);
    if (priceSum + laterMin + shippingFloor >= bestCost) return;

    for (const offer of trimmed[index]!) {
      const key = sellerKey(offer.seller);
      const price = offer.priceEur ?? Number.POSITIVE_INFINITY;
      const nextSellers = new Set(sellers);
      nextSellers.add(key);
      let rest = 0;
      for (let j = index + 1; j < trimmed.length; j++) {
        rest += trimmed[j]![0]?.priceEur ?? Number.POSITIVE_INFINITY;
      }
      if (priceSum + price + rest + shippingPerSellerEur * nextSellers.size >= bestCost) continue;
      chosen.push(offer);
      walk(index + 1, chosen, nextSellers, priceSum + price);
      chosen.pop();
    }
  };

  walk(0, [], new Set(), 0);
  return best;
}

/**
 * Three checks before anything is put in the cart:
 * the plan is not more expensive than buying each card at its own lowest price,
 * it is not more expensive than any one seller who has every card,
 * and a second run of the same choice agrees.
 * If one of those is cheaper, that cheaper plan is the one returned.
 */
export function confirmedOfferPlan<T extends PricedOffer>(
  lines: T[][],
  shippingPerSellerEur = CARDMARKET_SHIPPING_PER_SELLER_EUR
): T[] {
  let plan = chooseOffersIncludingShipping(lines, shippingPerSellerEur);

  const separate = lines.map((line) => cheapestOffer(line));
  if (totalWithShipping(separate, shippingPerSellerEur) + 0.001 < totalWithShipping(plan, shippingPerSellerEur)) {
    plan = separate;
  }

  const sellerSets = lines.map((line) => new Set(line.map((offer) => sellerKey(offer.seller)).filter(Boolean)));
  const shared = [...sellerSets[0]!].filter((key) => sellerSets.every((set) => set.has(key)));
  for (const key of shared) {
    const bundle = lines.map((line) =>
      cheapestOffer(line.filter((offer) => sellerKey(offer.seller) === key))
    );
    if (totalWithShipping(bundle, shippingPerSellerEur) + 0.001 < totalWithShipping(plan, shippingPerSellerEur)) {
      plan = bundle;
    }
  }

  const again = chooseOffersIncludingShipping(lines, shippingPerSellerEur);
  if (totalWithShipping(again, shippingPerSellerEur) + 0.001 < totalWithShipping(plan, shippingPerSellerEur)) {
    plan = again;
  }
  return plan;
}

/** Cardmarket seller country checkbox name for Germany on product filters. */
export const CARDMARKET_GERMANY_COUNTRY_INPUT = 'sellerCountry[7]';

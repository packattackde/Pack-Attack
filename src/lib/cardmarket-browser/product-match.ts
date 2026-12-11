/**
 * Pick the Cardmarket product (= one printing of a card) that matches a Pullforge order line.
 *
 * What Cardmarket shows (checked against the live site, Dec 2026):
 * - Product links look like `/en/<Game>/Products/Singles/<Expansion-Slug>/<Card-Slug>`.
 * - A search result tile has a title and the expansion name. Pokémon titles carry the set code
 *   and collector number — "Charizard ex (OBF 125)" — Magic titles are just the name, and the
 *   regular and "…: Extras" printings are both called "Esper Sentinel".
 * - The product page lists the collector number ("Number 328"), which settles those cases; that
 *   check is done by the caller for the candidates returned in `checkOnPage` / `alternatives`.
 *
 * The matcher refuses to guess: when it cannot tell which printing is meant it returns a failure
 * that lists what it saw, so an admin can paste the right product URL on the order line instead
 * of the wrong version being bought.
 *
 * Pullforge card data comes in TCGplayer style, e.g.
 *   name "Esper Sentinel (Showcase)", "Mewtwo ex - 157/128", "Professor's Research [Professor Sada] - 189/198 (Non-Holo)"
 *   set  "SWSH06: Chilling Reign", "Commander Legends: Battle for Baldur's Gate"
 * so names and set names are cleaned before they are compared with Cardmarket's.
 */

export type ProductCandidate = {
  /** Link target as found on the page (absolute or site-relative). */
  href: string;
  /** Product title as shown, e.g. "Charizard ex (OBF 125)" or "Lightning Bolt (V.1)". */
  text: string;
  /** Cardmarket's expansion name from the set symbol of the tile, e.g. "Modern Horizons 2: Extras". */
  expansion?: string;
  /** Text of this product's own result row, when the page has rows (used for set codes only). */
  rowText?: string;
  /** Collector number from the result row's own number column, when the page has one. */
  number?: string;
};

export type WantedPrinting = {
  cardName: string;
  setName?: string | null;
  setCode?: string | null;
  collectorNumber?: string | null;
};

export type ProductMatchedBy = 'set+number' | 'set' | 'set-approx' | 'only-result' | 'page-number';

export type ProductMatch =
  | {
      ok: true;
      candidate: ProductCandidate;
      matchedBy: ProductMatchedBy;
      /** The collector number was already confirmed from the search result. */
      numberConfirmed: boolean;
      /** Same card in sister sets — tried when the product page shows a different number. */
      alternatives: ProductCandidate[];
    }
  | {
      ok: false;
      /** no-products: empty search · no-name: other cards only · no-set: right card, not this set/number · ambiguous: several fit / not confirmable. */
      kind: 'no-products' | 'no-name' | 'no-set' | 'ambiguous';
      reason: string;
      candidates: ProductCandidate[];
      /** Products whose page can settle it by its collector number (empty when that cannot help). */
      checkOnPage: ProductCandidate[];
    };

const STOP_WORDS = new Set(['the', 'of', 'and', 'a']);
const FAB_PITCH = /^(red|yellow|blue)$/i;
/** "- 157/128", "- TG20/TG30", "- 58" at the end of a name. */
const TRAILING_NUMBER = /\s+-\s+([A-Za-z]{0,4}\d+[A-Za-z]?(?:\/[A-Za-z]{0,4}\d+[A-Za-z]?)?)\s*$/;
/** "Charizard ex (OBF 125)", "Mega Charizard X ex (m2a 223)", "Rayquaza VMAX (SIT TG20)". */
const TITLE_CODE = /^(.*\S)\s*\(([A-Za-z0-9]{1,8})\s+([A-Za-z]{0,3}\d+[A-Za-z]?)\)$/;
/** More product pages than this are not opened to compare collector numbers. */
const MAX_CHECK_ON_PAGE = 6;

export function normalizeForMatch(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(value: string): string[] {
  return normalizeForMatch(value).split(' ').filter(Boolean);
}

function significantTokens(value: string): string[] {
  return tokens(value).filter((t) => !STOP_WORDS.has(t));
}

function bracketNotes(cardName: string): string[] {
  return [...cardName.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) => m[1]!.trim()).filter(Boolean);
}

/**
 * The card's name the way Cardmarket writes it: version notes, bracket notes and trailing
 * collector numbers removed. A Flesh and Blood pitch colour stays — there it is part of the name.
 *   "Esper Sentinel (Showcase)" → "Esper Sentinel"
 *   "Professor's Research [Professor Sada] - 189/198 (Non-Holo)" → "Professor's Research"
 *   "Beckoning Hunger (Yellow)" → "Beckoning Hunger (Yellow)"
 */
export function cardmarketSearchName(cardName: string): string {
  const pitch = bracketNotes(cardName).find((n) => FAB_PITCH.test(n));
  const bare = cardName
    .replace(/[([][^)\]]*[)\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(TRAILING_NUMBER, '')
    .trim();
  return pitch ? `${bare} (${pitch})` : bare;
}

/** What to type into the search box: the bare name, without any bracket (also no pitch colour). */
export function cardmarketSearchQuery(cardName: string): string {
  return cardmarketSearchName(cardName)
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
}

/** Notes that mark a special version ("Showcase", "Alternate Art Secret", …), not a plain number. */
export function variantNotes(cardName: string): string[] {
  return bracketNotes(cardName).filter((n) => !FAB_PITCH.test(n) && !/^#?\d+$/.test(n));
}

/** Collector number written into the name: "Mewtwo ex - 157/128" → "157/128", "Ancient Tomb (0001)" → "0001". */
export function collectorNumberFromName(cardName: string): string | null {
  const withoutNotes = cardName.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s+/g, ' ').trim();
  const trailing = withoutNotes.match(TRAILING_NUMBER);
  if (trailing) return trailing[1]!;
  const inNote = bracketNotes(cardName).find((n) => /^#?\d+$/.test(n));
  return inNote ? inNote.replace('#', '') : null;
}

/** The collector number of an order line: the stored one, else the one written into the name. */
export function wantedCollectorNumber(wanted: WantedPrinting): string | null {
  return wanted.collectorNumber?.trim() || collectorNumberFromName(wanted.cardName);
}

/** "SWSH06: Chilling Reign" → "Chilling Reign" (a leading set code is not part of Cardmarket's name). */
export function cleanSetName(setName: string): string {
  return setName.replace(/^[A-Z]{1,5}\d{0,3}[a-z]?:\s+/, '').trim();
}

/** Only a real short code ("OBF", "OP01") — the stored value is often a long slug, which is ignored. */
function usableSetCode(setCode: string | null | undefined): string | null {
  const code = setCode?.trim();
  return code && code.length <= 6 && /^[A-Za-z0-9]+$/.test(code) ? code : null;
}

function bareNumber(value: string): string {
  return value
    .split('/')[0]!
    .trim()
    .toLowerCase()
    .replace(/^#/, '')
    .replace(/^([a-z]*)0+(?=\d)/, '$1');
}

/**
 * Do two collector numbers mean the same card? "095/203" = "95", "0001" = "1", "TG20/TG30" = "TG20";
 * with the set code Cardmarket shows next to it, "SWSH262" = "(SWSH 262)".
 */
export function sameCollectorNumber(wanted: string, shown: string, shownSetCode?: string | null): boolean {
  const a = bareNumber(wanted);
  const b = bareNumber(shown);
  if (!a || !b) return false;
  if (a === b) return true;
  return Boolean(shownSetCode) && a === bareNumber(`${shownSetCode}${shown.trim()}`);
}

/** "Charizard ex (OBF 125)From 1,99 €" → name "Charizard ex", set code "OBF", number "125". */
export function parseProductTitle(text: string): {
  title: string;
  name: string;
  setCode: string | null;
  number: string | null;
} {
  const title = text
    .replace(/\s+/g, ' ')
    .replace(/\s*From\s*[\d.,]+\s*€.*$/i, '')
    .trim();
  const m = title.match(TITLE_CODE);
  return m
    ? { title, name: m[1]!.trim(), setCode: m[2]!, number: m[3]! }
    : { title, name: title, setCode: null, number: null };
}

export function parseProductHref(
  href: string
): { setSlug: string; cardSlug: string | null } | null {
  const m = href.match(/\/Products\/Singles\/([^/?#]+)(?:\/([^/?#]+))?/);
  if (!m) return null;
  const decode = (s: string): string => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  return { setSlug: decode(m[1]!), cardSlug: m[2] ? decode(m[2]) : null };
}

function stripParentheticals(text: string): string {
  return text
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type Product = { candidate: ProductCandidate; setSlug: string; cardSlug: string };

/** 2 = same name, 1 = every word of the wanted name is present (needs confirmation), 0 = different card. */
function nameScore(product: Product, wantedName: string): number {
  const wanted = normalizeForMatch(wantedName);
  if (!wanted) return 0;
  const shown = parseProductTitle(product.candidate.text);
  const forms = [
    shown.title,
    shown.name,
    stripParentheticals(shown.name),
    product.cardSlug.replace(/-V\d+(?=-|$)/i, ''),
  ];
  if (forms.some((form) => normalizeForMatch(form) === wanted)) return 2;

  const have = new Set([...tokens(shown.title), ...tokens(product.cardSlug)]);
  return tokens(wantedName).every((t) => have.has(t)) ? 1 : 0;
}

/** 3 = same expansion, 2 = one name contains the other / same set code, 0 = other set. */
function setScore(product: Product, wanted: WantedPrinting): number {
  let score = 0;

  if (wanted.setName?.trim()) {
    const want = significantTokens(cleanSetName(wanted.setName));
    const wantSet = new Set(want);
    for (const shownName of [product.candidate.expansion, product.setSlug]) {
      if (!shownName) continue;
      const have = significantTokens(shownName);
      if (want.length === 0 || have.length === 0) continue;
      if (want.join(' ') === have.join(' ')) {
        score = 3;
      } else {
        const haveSet = new Set(have);
        if (have.every((t) => wantSet.has(t)) || want.every((t) => haveSet.has(t))) {
          score = Math.max(score, 2);
        }
      }
    }
  }

  const code = usableSetCode(wanted.setCode);
  if (score < 2 && code) {
    const want = normalizeForMatch(code);
    const shown = parseProductTitle(product.candidate.text);
    const haystack = ` ${normalizeForMatch(`${shown.title} ${product.candidate.rowText ?? ''}`)} `;
    if ((shown.setCode && normalizeForMatch(shown.setCode) === want) || haystack.includes(` ${want} `)) {
      score = 2;
    }
  }

  return score;
}

/**
 * Does the search result show the wanted collector number?
 * - `yes` / `no`: the result shows a number (number column, "(OBF 125)" in the title, or in the
 *   link slug) and it is / is not the wanted one.
 * - `unknown`: the result shows no number at all (Magic) — only the product page can tell.
 * Prices and stock counts never count, and the card name itself is ignored ("Porygon2").
 */
function numberEvidence(
  product: Product,
  collectorNumber: string,
  searchName: string
): 'yes' | 'no' | 'unknown' {
  const { candidate, cardSlug } = product;
  if (candidate.number?.trim()) {
    return sameCollectorNumber(collectorNumber, candidate.number) ? 'yes' : 'no';
  }
  const shown = parseProductTitle(candidate.text);
  if (shown.number) {
    return sameCollectorNumber(collectorNumber, shown.number, shown.setCode) ? 'yes' : 'no';
  }

  const nameTokens = tokens(searchName);
  const haystack = [shown.title, cardSlug]
    .map((part) => {
      let rest = ` ${normalizeForMatch(part.replace(/\bv\.?\s?\d+\b/gi, ' '))} `;
      for (const t of nameTokens) rest = rest.replace(` ${t} `, ' ');
      return rest;
    })
    .join(' ');
  if (!/\d/.test(haystack)) return 'unknown';

  const raw = bareNumber(collectorNumber);
  if (!raw) return 'unknown';
  if (/^\d+$/.test(raw)) {
    return new RegExp(`(^|[^0-9])0*${raw}([^0-9]|$)`).test(haystack) ? 'yes' : 'no';
  }
  // "tg20", "swsh123": letters, then the digits with optional leading zeros.
  const m = raw.match(/^([a-z]+)(\d+)([a-z]?)$/);
  if (!m) return haystack.includes(` ${raw} `) ? 'yes' : 'no';
  return new RegExp(`${m[1]}0*${m[2]}${m[3]}(?![0-9])`).test(haystack) ? 'yes' : 'no';
}

function describe(candidates: ProductCandidate[], limit = 6): string {
  const shown = candidates.slice(0, limit).map((c) => {
    const parsed = parseProductHref(c.href);
    return parsed ? `${parsed.setSlug}/${parsed.cardSlug ?? ''}` : c.href;
  });
  const more = candidates.length > limit ? ` (+${candidates.length - limit} more)` : '';
  return shown.join(', ') + more;
}

export const PRODUCT_URL_HINT = 'Paste the correct Cardmarket product URL on the order line and retry.';

export function pickProductCandidate(
  candidates: ProductCandidate[],
  wanted: WantedPrinting
): ProductMatch {
  const searchName = cardmarketSearchName(wanted.cardName);
  const number = wantedCollectorNumber(wanted);
  const variants = variantNotes(wanted.cardName);

  // Keep real product links only (expansion links have no card segment), one entry per product.
  const byHref = new Map<string, Product>();
  for (const candidate of candidates) {
    const parsed = parseProductHref(candidate.href);
    if (!parsed?.cardSlug) continue;
    const key = `${parsed.setSlug}/${parsed.cardSlug}`.toLowerCase();
    const existing = byHref.get(key);
    if (!existing || candidate.text.length > existing.candidate.text.length) {
      byHref.set(key, {
        candidate: {
          ...candidate,
          expansion: candidate.expansion ?? existing?.candidate.expansion,
          rowText: candidate.rowText ?? existing?.candidate.rowText,
          number: candidate.number ?? existing?.candidate.number,
        },
        setSlug: parsed.setSlug,
        cardSlug: parsed.cardSlug,
      });
    }
  }
  const products = [...byHref.values()];
  const only = (list: Array<{ candidate: ProductCandidate }>): ProductCandidate[] =>
    list.map((p) => p.candidate);
  const forPageCheck = (list: Array<{ candidate: ProductCandidate }>): ProductCandidate[] =>
    number && list.length > 0 && list.length <= MAX_CHECK_ON_PAGE ? only(list) : [];

  const scoredByName = products
    .map((p) => ({ ...p, name: nameScore(p, searchName) }))
    .filter((p) => p.name > 0);
  if (scoredByName.length === 0) {
    return {
      ok: false,
      kind: products.length === 0 ? 'no-products' : 'no-name',
      reason:
        products.length === 0
          ? `Cardmarket search returned no products for "${searchName}". ${PRODUCT_URL_HINT}`
          : `No Cardmarket product named "${searchName}" in the search results (saw: ${describe(
              only(products)
            )}). ${PRODUCT_URL_HINT}`,
      candidates: only(products),
      checkOnPage: [],
    };
  }
  const bestName = Math.max(...scoredByName.map((p) => p.name));
  const named = scoredByName
    .filter((p) => p.name === bestName)
    .map((p) => ({
      ...p,
      evidence: number ? numberEvidence(p, number, searchName) : ('unknown' as const),
    }));

  // A special version ("Showcase", "Alternate Art", …) or a name that only matched loosely must be
  // confirmed by the collector number — otherwise the regular (cheaper) printing would be bought.
  const strict = variants.length > 0 || bestName < 2;
  const strictWhy =
    variants.length > 0
      ? `"${wanted.cardName}" is a special version (${variants.join(', ')})`
      : `"${searchName}" only matched Cardmarket names loosely`;

  const hasSetInfo = Boolean(wanted.setName?.trim() || usableSetCode(wanted.setCode));
  if (!hasSetInfo) {
    if (named.length === 1 && !strict && named[0]!.evidence !== 'no') {
      return {
        ok: true,
        candidate: named[0]!.candidate,
        matchedBy: 'only-result',
        numberConfirmed: named[0]!.evidence === 'yes',
        alternatives: [],
      };
    }
    return {
      ok: false,
      kind: 'ambiguous',
      reason:
        (strict
          ? `${strictWhy} and this order line has no set information`
          : `"${searchName}" has ${named.length} printings on Cardmarket and this order line has no set information`) +
        ` (${describe(only(named))}). ${PRODUCT_URL_HINT}`,
      candidates: only(named),
      checkOnPage: forPageCheck(named.filter((p) => p.evidence === 'unknown')),
    };
  }

  const scoredBySet = named.map((p) => ({ ...p, set: setScore(p, wanted) }));
  const bestSet = Math.max(...scoredBySet.map((p) => p.set));
  const setLabel = wanted.setName?.trim() || wanted.setCode || '';
  if (bestSet === 0) {
    return {
      ok: false,
      kind: 'no-set',
      reason:
        `Found ${named.length} Cardmarket product(s) named "${searchName}" but none in set "${setLabel}" ` +
        `(saw: ${describe(only(named))}). ${PRODUCT_URL_HINT}`,
      candidates: only(named),
      checkOnPage: [],
    };
  }

  // Special versions often sit in a sister expansion ("…: Extras"), so every fitting set counts.
  const pool = scoredBySet.filter((p) => p.set >= 2);
  const numberLabel = number ? `#${number}` : '(none stored)';

  if (strict) {
    const confirmed = pool.filter((p) => p.evidence === 'yes');
    if (confirmed.length === 1) {
      return {
        ok: true,
        candidate: confirmed[0]!.candidate,
        matchedBy: confirmed[0]!.set === 3 ? 'set+number' : 'set-approx',
        numberConfirmed: true,
        alternatives: [],
      };
    }
    const open = pool.filter((p) => p.evidence === 'unknown');
    return {
      ok: false,
      // Every result shows another number: the wanted one may be on a later result page.
      kind: confirmed.length === 0 && open.length === 0 ? 'no-set' : 'ambiguous',
      reason:
        `${strictWhy}; it could not be confirmed by collector number ${numberLabel} ` +
        `among: ${describe(only(pool))}. ${PRODUCT_URL_HINT}`,
      candidates: only(pool),
      checkOnPage: confirmed.length === 0 ? forPageCheck(open) : [],
    };
  }

  // Regular printing: the best-fitting set, minus results that show a different number.
  const fitting = scoredBySet.filter((p) => p.set === bestSet);
  let top = fitting.filter((p) => p.evidence !== 'no');
  if (top.length === 0) {
    return {
      ok: false,
      kind: 'no-set',
      reason:
        `Found "${searchName}" in set "${setLabel}" on Cardmarket, but not with collector number ${numberLabel} ` +
        `(saw: ${describe(only(fitting))}). ${PRODUCT_URL_HINT}`,
      candidates: only(fitting),
      checkOnPage: [],
    };
  }
  const byNumber = top.filter((p) => p.evidence === 'yes');
  const usedNumber = byNumber.length > 0;
  if (usedNumber) top = byNumber;

  if (top.length > 1) {
    return {
      ok: false,
      kind: 'ambiguous',
      reason:
        `"${searchName}" has ${top.length} versions in set "${setLabel}" on Cardmarket ` +
        `(${describe(only(top))}) and the collector number ` +
        `${number ? `#${number} ` : ''}does not single one out. ${PRODUCT_URL_HINT}`,
      candidates: only(top),
      checkOnPage: usedNumber ? [] : forPageCheck(top),
    };
  }

  const chosen = top[0]!;
  return {
    ok: true,
    candidate: chosen.candidate,
    matchedBy: bestSet === 3 ? (usedNumber ? 'set+number' : 'set') : 'set-approx',
    numberConfirmed: usedNumber,
    alternatives: only(pool.filter((p) => p !== chosen && p.evidence !== 'no')).slice(
      0,
      MAX_CHECK_ON_PAGE
    ),
  };
}

const PRODUCT_URL_PATTERN =
  /^https:\/\/www\.cardmarket\.com\/[a-z]{2}\/[A-Za-z]+\/Products\/Singles\/[^/?#]+\/[^/?#]+/;

/** Admin override: must be a Cardmarket single-card product page. Returns the URL without query/hash. */
export function normalizeCardmarketProductUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!PRODUCT_URL_PATTERN.test(trimmed)) return null;
  return trimmed.split(/[?#]/)[0]!;
}

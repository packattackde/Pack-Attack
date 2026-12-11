/**
 * Pick the Cardmarket product (= one printing of a card) that matches a Pullforge order line.
 *
 * Cardmarket product links look like `/en/<Game>/Products/Singles/<Expansion-Slug>/<Card-Slug>`.
 * The matcher relies on that URL shape plus the link text, and refuses to guess: when it cannot
 * tell which printing is meant it returns a failure that lists what it saw, so an admin can paste
 * the right product URL on the order line instead of the wrong version being bought.
 *
 * Pullforge card data comes in TCGplayer style, e.g.
 *   name "Esper Sentinel (Showcase)", "Mewtwo ex - 157/128", "Professor's Research [Professor Sada] - 189/198 (Non-Holo)"
 *   set  "SWSH06: Chilling Reign", "Commander Legends: Battle for Baldur's Gate"
 * so names and set names are cleaned before they are compared with Cardmarket's.
 */

export type ProductCandidate = {
  /** Link target as found on the page (absolute or site-relative). */
  href: string;
  /** Visible link text, e.g. "Lightning Bolt (V.1)". */
  text: string;
  /** Text of the whole result row, when available (used for set codes only). */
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

export type ProductMatchedBy = 'set+number' | 'set' | 'set-approx' | 'only-result';

export type ProductMatch =
  | { ok: true; candidate: ProductCandidate; matchedBy: ProductMatchedBy }
  | {
      ok: false;
      /** no-products: empty search · no-name: other cards only · no-set: right card, wrong sets · ambiguous: several fit / not confirmable. */
      kind: 'no-products' | 'no-name' | 'no-set' | 'ambiguous';
      reason: string;
      candidates: ProductCandidate[];
    };

const STOP_WORDS = new Set(['the', 'of', 'and', 'a']);
const FAB_PITCH = /^(red|yellow|blue)$/i;
/** "- 157/128", "- TG20/TG30", "- 58" at the end of a name. */
const TRAILING_NUMBER = /\s+-\s+([A-Za-z]{0,4}\d+[A-Za-z]?(?:\/[A-Za-z]{0,4}\d+[A-Za-z]?)?)\s*$/;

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
 * The name to type into Cardmarket's search: version notes, bracket notes and trailing collector
 * numbers removed. A Flesh and Blood pitch colour stays — there it is part of the card's name.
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

/** "SWSH06: Chilling Reign" → "Chilling Reign" (a leading set code is not part of Cardmarket's name). */
export function cleanSetName(setName: string): string {
  return setName.replace(/^[A-Z]{1,5}\d{0,3}[a-z]?:\s+/, '').trim();
}

/** Only a real short code ("OBF", "OP01") — the stored value is often a long slug, which is ignored. */
function usableSetCode(setCode: string | null | undefined): string | null {
  const code = setCode?.trim();
  return code && code.length <= 6 && /^[A-Za-z0-9]+$/.test(code) ? code : null;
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

/** 2 = same name, 1 = every word of the wanted name is present (needs confirmation), 0 = different card. */
function nameScore(candidate: ProductCandidate, cardSlug: string, wantedName: string): number {
  const wanted = normalizeForMatch(wantedName);
  if (!wanted) return 0;
  if (normalizeForMatch(candidate.text) === wanted) return 2;
  if (normalizeForMatch(stripParentheticals(candidate.text)) === wanted) return 2;
  if (normalizeForMatch(cardSlug.replace(/-V\d+(?=-|$)/i, '')) === wanted) return 2;

  const have = new Set([...tokens(candidate.text), ...tokens(cardSlug)]);
  return tokens(wantedName).every((t) => have.has(t)) ? 1 : 0;
}

/** 3 = same expansion, 2 = one name contains the other / set code shown on the row, 0 = other set. */
function setScore(candidate: ProductCandidate, setSlug: string, wanted: WantedPrinting): number {
  let score = 0;

  if (wanted.setName?.trim()) {
    const want = significantTokens(cleanSetName(wanted.setName));
    const have = significantTokens(setSlug);
    if (want.length > 0 && have.length > 0) {
      if (want.join(' ') === have.join(' ')) {
        score = 3;
      } else {
        const wantSet = new Set(want);
        const haveSet = new Set(have);
        if (have.every((t) => wantSet.has(t)) || want.every((t) => haveSet.has(t))) score = 2;
      }
    }
  }

  const code = usableSetCode(wanted.setCode);
  if (score < 2 && code) {
    const haystack = ` ${normalizeForMatch(`${candidate.text} ${candidate.rowText ?? ''}`)} `;
    if (haystack.includes(` ${normalizeForMatch(code)} `)) score = 2;
  }

  return score;
}

/**
 * Is the collector number part of the product's link text or URL slug (e.g. "…-V1-OBF125")?
 * Only those two are trusted: the rest of a result row holds prices and stock counts, which
 * would match small numbers by accident. The card name itself is removed first ("Porygon2").
 */
function numberMatches(
  candidate: ProductCandidate,
  cardSlug: string,
  collectorNumber: string,
  searchName: string
): boolean {
  const raw = collectorNumber.split('/')[0]!.trim().toLowerCase();
  if (!raw) return false;

  // The row's own number column is the best evidence: compare it exactly.
  const shown = candidate.number?.split('/')[0]!.trim().toLowerCase();
  if (shown) {
    const bare = (value: string): string => value.replace(/^#/, '').replace(/^0+(?=\d)/, '');
    return bare(shown) === bare(raw);
  }

  const nameTokens = tokens(searchName);
  const haystack = [candidate.text, cardSlug]
    .map((part) => {
      let rest = ` ${normalizeForMatch(part.replace(/\bv\.?\s?\d+\b/gi, ' '))} `;
      for (const t of nameTokens) rest = rest.replace(` ${t} `, ' ');
      return rest;
    })
    .join(' ');

  if (/^\d+$/.test(raw)) {
    const n = raw.replace(/^0+(?=\d)/, '');
    return new RegExp(`(^|[^0-9])0*${n}([^0-9]|$)`).test(haystack);
  }
  // "tg20", "swsh123": letters, then the digits with optional leading zeros.
  const m = raw.match(/^([a-z]+)0*(\d+)([a-z]?)$/);
  if (!m) return haystack.includes(` ${raw} `);
  return new RegExp(`${m[1]}0*${m[2]}${m[3]}(?![0-9])`).test(haystack);
}

function describe(candidates: ProductCandidate[], limit = 6): string {
  const shown = candidates.slice(0, limit).map((c) => {
    const parsed = parseProductHref(c.href);
    return parsed ? `${parsed.setSlug}/${parsed.cardSlug ?? ''}` : c.href;
  });
  const more = candidates.length > limit ? ` (+${candidates.length - limit} more)` : '';
  return shown.join(', ') + more;
}

const OVERRIDE_HINT = 'Paste the correct Cardmarket product URL on the order line and retry.';

export function pickProductCandidate(
  candidates: ProductCandidate[],
  wanted: WantedPrinting
): ProductMatch {
  const searchName = cardmarketSearchName(wanted.cardName);
  const number = wanted.collectorNumber?.trim() || collectorNumberFromName(wanted.cardName);
  const variants = variantNotes(wanted.cardName);

  // Keep real product links only (expansion links have no card segment), one entry per product.
  const byHref = new Map<string, { candidate: ProductCandidate; setSlug: string; cardSlug: string }>();
  for (const candidate of candidates) {
    const parsed = parseProductHref(candidate.href);
    if (!parsed?.cardSlug) continue;
    const key = `${parsed.setSlug}/${parsed.cardSlug}`.toLowerCase();
    const existing = byHref.get(key);
    if (!existing || candidate.text.length > existing.candidate.text.length) {
      byHref.set(key, {
        candidate: {
          ...candidate,
          rowText: candidate.rowText ?? existing?.candidate.rowText,
          number: candidate.number ?? existing?.candidate.number,
        },
        setSlug: parsed.setSlug,
        cardSlug: parsed.cardSlug,
      });
    }
  }
  const products = [...byHref.values()];

  const scoredByName = products
    .map((p) => ({ ...p, name: nameScore(p.candidate, p.cardSlug, searchName) }))
    .filter((p) => p.name > 0);
  if (scoredByName.length === 0) {
    return {
      ok: false,
      kind: products.length === 0 ? 'no-products' : 'no-name',
      reason:
        products.length === 0
          ? `Cardmarket search returned no products for "${searchName}". ${OVERRIDE_HINT}`
          : `No Cardmarket product named "${searchName}" in the search results (saw: ${describe(
              products.map((p) => p.candidate)
            )}). ${OVERRIDE_HINT}`,
      candidates: products.map((p) => p.candidate),
    };
  }
  const bestName = Math.max(...scoredByName.map((p) => p.name));
  const named = scoredByName.filter((p) => p.name === bestName);

  // A special version ("Showcase", "Alternate Art", …) or a name that only matched loosely must be
  // confirmed by the collector number — otherwise the regular (cheaper) printing would be bought.
  const strict = variants.length > 0 || bestName < 2;
  const strictWhy =
    variants.length > 0
      ? `"${wanted.cardName}" is a special version (${variants.join(', ')})`
      : `"${searchName}" only matched Cardmarket names loosely`;

  const hasSetInfo = Boolean(wanted.setName?.trim() || usableSetCode(wanted.setCode));
  if (!hasSetInfo) {
    if (named.length === 1 && !strict) {
      return { ok: true, candidate: named[0]!.candidate, matchedBy: 'only-result' };
    }
    return {
      ok: false,
      kind: 'ambiguous',
      reason:
        (strict
          ? `${strictWhy} and this order line has no set information`
          : `"${searchName}" has ${named.length} printings on Cardmarket and this order line has no set information`) +
        ` (${describe(named.map((p) => p.candidate))}). ${OVERRIDE_HINT}`,
      candidates: named.map((p) => p.candidate),
    };
  }

  const scoredBySet = named.map((p) => ({ ...p, set: setScore(p.candidate, p.setSlug, wanted) }));
  const bestSet = Math.max(...scoredBySet.map((p) => p.set));
  const setLabel = wanted.setName?.trim() || wanted.setCode || '';
  if (bestSet === 0) {
    return {
      ok: false,
      kind: 'no-set',
      reason:
        `Found ${named.length} Cardmarket product(s) named "${searchName}" but none in set "${setLabel}" ` +
        `(saw: ${describe(named.map((p) => p.candidate))}). ${OVERRIDE_HINT}`,
      candidates: named.map((p) => p.candidate),
    };
  }

  if (strict) {
    // Special versions often sit in a sister expansion ("… Extras"), so look at every set that fits.
    const pool = scoredBySet.filter((p) => p.set >= 2);
    const confirmed = number
      ? pool.filter((p) => numberMatches(p.candidate, p.cardSlug, number, searchName))
      : [];
    if (confirmed.length === 1) {
      return {
        ok: true,
        candidate: confirmed[0]!.candidate,
        matchedBy: confirmed[0]!.set === 3 ? 'set+number' : 'set-approx',
      };
    }
    return {
      ok: false,
      kind: 'ambiguous',
      reason:
        `${strictWhy}; it could not be confirmed by collector number ${number ? `#${number}` : '(none stored)'} ` +
        `among: ${describe(pool.map((p) => p.candidate))}. ${OVERRIDE_HINT}`,
      candidates: pool.map((p) => p.candidate),
    };
  }

  let top = scoredBySet.filter((p) => p.set === bestSet);
  let usedNumber = false;
  if (number) {
    const byNumber = top.filter((p) => numberMatches(p.candidate, p.cardSlug, number, searchName));
    if (byNumber.length > 0) {
      usedNumber = true;
      top = byNumber;
    }
  }

  if (top.length > 1) {
    return {
      ok: false,
      kind: 'ambiguous',
      reason:
        `"${searchName}" has ${top.length} versions in set "${setLabel}" on Cardmarket ` +
        `(${describe(top.map((p) => p.candidate))}) and the collector number ` +
        `${number ? `#${number} ` : ''}does not single one out. ${OVERRIDE_HINT}`,
      candidates: top.map((p) => p.candidate),
    };
  }

  const matchedBy: ProductMatchedBy =
    bestSet === 3 ? (usedNumber ? 'set+number' : 'set') : 'set-approx';
  return { ok: true, candidate: top[0]!.candidate, matchedBy };
}

const PRODUCT_URL_PATTERN =
  /^https:\/\/www\.cardmarket\.com\/[a-z]{2}\/[A-Za-z]+\/Products\/Singles\/[^/?#]+\/[^/?#]+/;

/** Admin override: must be a Cardmarket single-card product page. Returns the URL without query/hash. */
export function normalizeCardmarketProductUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!PRODUCT_URL_PATTERN.test(trimmed)) return null;
  return trimmed.split(/[?#]/)[0]!;
}

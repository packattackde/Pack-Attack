/**
 * Pick the Cardmarket product (= one printing of a card) that matches a Pullforge order line.
 *
 * Cardmarket product links look like `/en/<Game>/Products/Singles/<Expansion-Slug>/<Card-Slug>`.
 * The matcher relies on that URL shape plus the link text, and refuses to guess: when it cannot
 * tell which printing is meant it returns a failure that lists what it saw, so an admin can paste
 * the right product URL on the order line instead of the wrong version being bought.
 */

export type ProductCandidate = {
  /** Link target as found on the page (absolute or site-relative). */
  href: string;
  /** Visible link text, e.g. "Lightning Bolt (V.1)" or "Charizard ex (OBF 125)". */
  text: string;
  /** Text of the whole result row, when available (expansion name, number). */
  rowText?: string;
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
      /** no-products: empty search · no-name: other cards only · no-set: right card, wrong sets · ambiguous: several fit. */
      kind: 'no-products' | 'no-name' | 'no-set' | 'ambiguous';
      reason: string;
      candidates: ProductCandidate[];
    };

const STOP_WORDS = new Set(['the', 'of', 'and', 'a']);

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

/** Link text without trailing version / number notes: "Lightning Bolt (V.1)" → "Lightning Bolt". */
function stripParentheticals(text: string): string {
  return text.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

/** 2 = same name, 1 = every word of the wanted name is present, 0 = different card. */
function nameScore(candidate: ProductCandidate, cardSlug: string, wantedName: string): number {
  const wanted = normalizeForMatch(wantedName);
  if (!wanted) return 0;
  if (normalizeForMatch(stripParentheticals(candidate.text)) === wanted) return 2;
  const slugName = normalizeForMatch(cardSlug.replace(/-V\d+$/i, ''));
  if (slugName === wanted) return 2;

  const have = new Set([...tokens(candidate.text), ...tokens(cardSlug)]);
  return tokens(wantedName).every((t) => have.has(t)) ? 1 : 0;
}

/** 3 = same expansion, 2 = one name contains the other / set code shown on the row, 0 = other set. */
function setScore(
  candidate: ProductCandidate,
  setSlug: string,
  wanted: WantedPrinting
): number {
  let score = 0;

  if (wanted.setName) {
    const want = significantTokens(wanted.setName);
    const have = significantTokens(setSlug);
    if (want.length > 0 && have.length > 0) {
      if (want.join(' ') === have.join(' ')) {
        score = 3;
      } else {
        const wantSet = new Set(want);
        const haveSet = new Set(have);
        const haveInWant = have.every((t) => wantSet.has(t));
        const wantInHave = want.every((t) => haveSet.has(t));
        if (haveInWant || wantInHave) score = 2;
      }
    }
  }

  if (score < 2 && wanted.setCode) {
    const code = normalizeForMatch(wanted.setCode);
    if (code.length >= 2) {
      const haystack = ` ${normalizeForMatch(`${candidate.text} ${candidate.rowText ?? ''}`)} `;
      if (haystack.includes(` ${code} `)) score = 2;
    }
  }

  return score;
}

function numberMatches(candidate: ProductCandidate, cardSlug: string, collectorNumber: string): boolean {
  const raw = collectorNumber.split('/')[0]!.trim().toLowerCase();
  const number = /^\d+$/.test(raw) ? raw.replace(/^0+(?=\d)/, '') : raw;
  if (!number) return false;

  // "(V.1)" is a Cardmarket version label, not a collector number.
  const haystack = `${candidate.text} ${cardSlug} ${candidate.rowText ?? ''}`
    .toLowerCase()
    .replace(/\bv\.?\s?\d+\b/g, ' ');
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = /^\d+$/.test(number)
    ? new RegExp(`(^|[^0-9])0*${escaped}([^0-9]|$)`)
    : new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`);
  return pattern.test(haystack);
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
        },
        setSlug: parsed.setSlug,
        cardSlug: parsed.cardSlug,
      });
    }
  }
  const products = [...byHref.values()];

  const scoredByName = products
    .map((p) => ({ ...p, name: nameScore(p.candidate, p.cardSlug, wanted.cardName) }))
    .filter((p) => p.name > 0);
  if (scoredByName.length === 0) {
    return {
      ok: false,
      kind: products.length === 0 ? 'no-products' : 'no-name',
      reason:
        products.length === 0
          ? `Cardmarket search returned no products for "${wanted.cardName}". ${OVERRIDE_HINT}`
          : `No Cardmarket product named "${wanted.cardName}" in the search results (saw: ${describe(
              products.map((p) => p.candidate)
            )}). ${OVERRIDE_HINT}`,
      candidates: products.map((p) => p.candidate),
    };
  }
  const bestName = Math.max(...scoredByName.map((p) => p.name));
  const named = scoredByName.filter((p) => p.name === bestName);

  const hasSetInfo = Boolean(wanted.setName?.trim() || wanted.setCode?.trim());
  if (!hasSetInfo) {
    if (named.length === 1) {
      return { ok: true, candidate: named[0]!.candidate, matchedBy: 'only-result' };
    }
    return {
      ok: false,
      kind: 'ambiguous',
      reason:
        `"${wanted.cardName}" has ${named.length} printings on Cardmarket and this order line has no set ` +
        `information (${describe(named.map((p) => p.candidate))}). ${OVERRIDE_HINT}`,
      candidates: named.map((p) => p.candidate),
    };
  }

  const scoredBySet = named.map((p) => ({ ...p, set: setScore(p.candidate, p.setSlug, wanted) }));
  const bestSet = Math.max(...scoredBySet.map((p) => p.set));
  const setLabel = [wanted.setName, wanted.setCode ? `(${wanted.setCode})` : null]
    .filter(Boolean)
    .join(' ');
  if (bestSet === 0) {
    return {
      ok: false,
      kind: 'no-set',
      reason:
        `Found ${named.length} Cardmarket product(s) named "${wanted.cardName}" but none in set ${setLabel} ` +
        `(saw: ${describe(named.map((p) => p.candidate))}). ${OVERRIDE_HINT}`,
      candidates: named.map((p) => p.candidate),
    };
  }

  let top = scoredBySet.filter((p) => p.set === bestSet);
  let usedNumber = false;
  if (wanted.collectorNumber?.trim()) {
    const byNumber = top.filter((p) =>
      numberMatches(p.candidate, p.cardSlug, wanted.collectorNumber!)
    );
    if (byNumber.length > 0) {
      usedNumber = byNumber.length < top.length || top.length === 1;
      top = byNumber;
    }
  }

  if (top.length > 1) {
    return {
      ok: false,
      kind: 'ambiguous',
      reason:
        `"${wanted.cardName}" has ${top.length} versions in set ${setLabel} on Cardmarket ` +
        `(${describe(top.map((p) => p.candidate))}) and the collector number ` +
        `${wanted.collectorNumber ? `#${wanted.collectorNumber} ` : ''}does not single one out. ${OVERRIDE_HINT}`,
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

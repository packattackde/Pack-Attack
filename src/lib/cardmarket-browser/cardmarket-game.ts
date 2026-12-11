/** Cardmarket URL segment per TCG (en/…/Products/Singles). */
export type CardmarketGameSlug =
  | 'Magic'
  | 'FleshAndBlood'
  | 'Pokemon'
  | 'OnePiece'
  | 'Lorcana'
  | 'YuGiOh';

/** Pullforge `CardGame` enum value → Cardmarket game path. */
const GAME_SLUG_BY_SOURCE_GAME: Record<string, CardmarketGameSlug> = {
  MAGIC_THE_GATHERING: 'Magic',
  POKEMON: 'Pokemon',
  ONE_PIECE: 'OnePiece',
  LORCANA: 'Lorcana',
  YUGIOH: 'YuGiOh',
  FLESH_AND_BLOOD: 'FleshAndBlood',
};

const FAB_PITCH_SUFFIX = /\((?:Red|Yellow|Blue)\)\s*$/i;

/**
 * Last-resort guess from the card name. Only used for old order lines that were created before
 * the game was stored on the line; it cannot tell Pokémon, One Piece, Lorcana or Yu-Gi-Oh! apart.
 */
export function inferCardmarketGameSlug(cardName: string): CardmarketGameSlug {
  if (FAB_PITCH_SUFFIX.test(cardName.trim())) {
    return 'FleshAndBlood';
  }
  return 'Magic';
}

const KNOWN_SLUGS = new Set<string>(Object.values(GAME_SLUG_BY_SOURCE_GAME));

/** Game segment of a Cardmarket URL (`/en/Pokemon/Products/…` → `Pokemon`). */
export function cardmarketGameSlugFromUrl(url: string | null | undefined): CardmarketGameSlug | null {
  const m = url?.match(/cardmarket\.com\/[a-z]{2}\/([A-Za-z]+)\//);
  return m && KNOWN_SLUGS.has(m[1]!) ? (m[1] as CardmarketGameSlug) : null;
}

/**
 * Game for one order line: an admin-chosen product URL wins, then the stored game, and only for
 * old lines without either the name-based guess.
 */
export function cardmarketGameSlugFor(
  sourceGame: string | null | undefined,
  cardName: string,
  productUrl?: string | null
): CardmarketGameSlug {
  const fromUrl = cardmarketGameSlugFromUrl(productUrl);
  if (fromUrl) return fromUrl;
  const known = sourceGame ? GAME_SLUG_BY_SOURCE_GAME[sourceGame] : undefined;
  return known ?? inferCardmarketGameSlug(cardName);
}

export function assertSingleCardmarketGame(cardNames: string[]): CardmarketGameSlug {
  return assertSingleCardmarketGameForLines(cardNames.map((cardName) => ({ cardName })));
}

/** One Pullforge order → one Cardmarket cart, so all lines must be the same game. */
export function assertSingleCardmarketGameForLines(
  lines: Array<{
    cardName: string;
    sourceGame?: string | null;
    cardmarketProductUrl?: string | null;
  }>
): CardmarketGameSlug {
  const slugs = new Set(
    lines.map((l) => cardmarketGameSlugFor(l.sourceGame, l.cardName, l.cardmarketProductUrl))
  );
  if (slugs.size > 1) {
    throw new Error(
      `Order mixes different Cardmarket games (${[...slugs].join(' + ')}). Fulfill as separate orders.`
    );
  }
  return slugs.values().next().value ?? 'Magic';
}

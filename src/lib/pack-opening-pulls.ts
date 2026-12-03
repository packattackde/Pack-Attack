/** Pull shape returned by /api/packs/open and fed into PackOpeningFlow */
export type OpeningPull = {
  id: string;
  card: {
    id: string;
    name: string;
    imageUrlGatherer: string;
    coinValue: number;
    rarity: string;
  };
};

/** Drop or fix pulls that would crash the opening UI (missing card, image, etc.). */
export function normalizePullsForOpening(pulls: unknown[]): OpeningPull[] {
  const normalized: OpeningPull[] = [];

  for (const raw of pulls) {
    if (!raw || typeof raw !== 'object') continue;
    const pull = raw as {
      id?: string;
      card?: {
        id?: string;
        name?: string;
        imageUrlGatherer?: string | null;
        imageUrlScryfall?: string | null;
        coinValue?: number | string | null;
        rarity?: string | null;
      } | null;
    };

    const id = pull.id?.trim();
    const card = pull.card;
    if (!id || !card) continue;

    const image = (
      card.imageUrlGatherer?.trim() ||
      card.imageUrlScryfall?.trim() ||
      ''
    );
    if (!image) continue;

    normalized.push({
      id,
      card: {
        id: card.id?.trim() || id,
        name: card.name?.trim() || 'Unknown Card',
        imageUrlGatherer: image,
        coinValue: Math.max(0, Number(card.coinValue) || 0),
        rarity: card.rarity?.trim() || 'common',
      },
    });
  }

  return normalized;
}

export function pickBestPullId(pulls: OpeningPull[]): string | null {
  if (!pulls.length) return null;
  const best = pulls.reduce((a, b) =>
    b.card.coinValue > a.card.coinValue ? b : a,
  );
  return best.id;
}
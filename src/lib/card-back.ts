/**
 * Rendered from `scripts/card-back/pullforge-card-back.html`.
 * Public assets are served with a one-year immutable cache, so a redesign needs a new
 * filename (bump the `_vN` suffix here and in `scripts/card-back/render.mjs`).
 */
export const DEFAULT_CARD_BACK_FILENAME = 'pullforge_card_back_v2.jpg';
export const DEFAULT_CARD_BACK_SRC = `/assets/card-backs/${DEFAULT_CARD_BACK_FILENAME}`;

/**
 * `Box.cardBackUrl` stores only a filename inside `/public/assets/card-backs`
 * (admin box editor); empty/null means "use the default back". Always returns a loadable src.
 */
export function resolveCardBackSrc(cardBackUrl?: string | null): string {
  const name = cardBackUrl?.trim();
  if (!name) return DEFAULT_CARD_BACK_SRC;
  if (name.startsWith('/') || /^https?:\/\//i.test(name)) return name;
  return `/assets/card-backs/${encodeURIComponent(name)}`;
}

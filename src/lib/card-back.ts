/** Rendered from `scripts/card-back/pullforge-card-back.html`. */
export const DEFAULT_CARD_BACK_SRC = '/assets/card-backs/pullforge_card_back.jpg';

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

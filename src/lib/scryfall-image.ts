/**
 * Build a stable Scryfall CDN image URL from a card UUID.
 * Prefer this over api.scryfall.com `?format=image` links (redirects break Next image optimization).
 */
export function scryfallCardImageUrl(
  scryfallId: string,
  size: 'small' | 'normal' | 'large' = 'normal',
): string {
  const id = scryfallId.trim();
  if (!id || id.length < 2) return '';
  return `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`;
}

/** If the URL is Scryfall's image API, rewrite to the CDN when we can parse the UUID. */
export function normalizeScryfallImageUrl(url: string): string {
  if (!url) return url;
  const apiMatch = url.match(
    /^https:\/\/api\.scryfall\.com\/cards\/([0-9a-f-]{36})(?:\?|$)/i,
  );
  if (apiMatch) {
    return scryfallCardImageUrl(apiMatch[1]);
  }
  return url;
}
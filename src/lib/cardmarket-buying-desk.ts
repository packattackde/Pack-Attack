/**
 * Buying desk state for Cardmarket orders. A person buys; nothing is added to a cart by software.
 * Pure helpers — shared by the admin UI and the order routes.
 */
import { cardmarketGameSlugFor } from '@/lib/cardmarket-browser/cardmarket-game';
import { cardmarketProductSearchUrl, cardmarketShoppingCartUrl } from '@/lib/cardmarket-browser/links';
import { cardmarketSearchQuery } from '@/lib/cardmarket-browser/product-match';
import { cardmarketLanguageName } from '@/lib/cardmarket-browser/seller-rules';

export type BuyingDeskState = 'idle' | 'waiting' | 'claimed' | 'bought' | 'paid';

export type BuyingDeskOrderFields = {
  cardmarketQueuedAt: Date | string | null;
  cardmarketPreparedAt: Date | string | null;
  cardmarketPaidAt: Date | string | null;
  cardmarketClaimedAt: Date | string | null;
};

export type BuyingDeskLine = {
  cardmarketBuyStatus: string | null;
};

export const CARDMARKET_ORDER_INTERNAL_OMIT = {
  cardmarketResult: true,
  cardmarketLastError: true,
  cardmarketClaimedById: true,
  cardmarketClaimedByName: true,
  cardmarketClaimedAt: true,
  cardmarketInvoiceFile: true,
  cardmarketInvoiceName: true,
  cardmarketInvoiceUploadedAt: true,
} as const;

export const CARDMARKET_ITEM_INTERNAL_OMIT = {
  cardmarketProductUrl: true,
  cardmarketBuyStatus: true,
  cardmarketBoughtAt: true,
} as const;

export function buyingDeskState(order: BuyingDeskOrderFields): BuyingDeskState {
  if (order.cardmarketPaidAt) return 'paid';
  if (order.cardmarketPreparedAt) return 'bought';
  if (order.cardmarketClaimedAt) return 'claimed';
  if (order.cardmarketQueuedAt) return 'waiting';
  return 'idle';
}

/** Every line is marked bought. A missing card keeps the order open. */
export function allLinesBought(lines: BuyingDeskLine[]): boolean {
  return lines.length > 0 && lines.every((line) => line.cardmarketBuyStatus === 'bought');
}

export function buyingDeskCardmarketUrl(item: {
  cardName: string;
  sourceGame: string | null;
  cardmarketProductUrl: string | null;
}): string {
  const saved = item.cardmarketProductUrl?.trim();
  if (saved) return saved;
  const game = cardmarketGameSlugFor(item.sourceGame, item.cardName, item.cardmarketProductUrl);
  const query = cardmarketSearchQuery(item.cardName) || item.cardName;
  return cardmarketProductSearchUrl(query, { game });
}

export function buyingDeskCartUrl(
  items: Array<{ cardName: string; sourceGame: string | null; cardmarketProductUrl: string | null }>
): string {
  const first = items[0];
  const game = first
    ? cardmarketGameSlugFor(first.sourceGame, first.cardName, first.cardmarketProductUrl)
    : 'Magic';
  return cardmarketShoppingCartUrl({ game });
}

export function buyingDeskLanguage(language: string | null | undefined): string {
  return cardmarketLanguageName(language);
}

export function buyerLabel(name: string | null | undefined, email: string | null | undefined): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  const mail = email?.trim();
  if (mail) return mail;
  return 'Admin';
}

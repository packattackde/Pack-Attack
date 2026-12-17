/** Queue state of an order in the Cardmarket flow. Pure — shared by server code and the admin UI. */
export type CardmarketQueueState = 'idle' | 'queued' | 'running' | 'ready' | 'error' | 'paid';

export type CardmarketQueueFields = {
  cardmarketQueuedAt: Date | string | null;
  cardmarketStartedAt: Date | string | null;
  cardmarketPreparedAt: Date | string | null;
  cardmarketPaidAt: Date | string | null;
  cardmarketLastError: string | null;
};

/**
 * The cart page showed at least this many articles. An unread count is not a confirmation:
 * clicking add is not enough to say the card is in the cart.
 */
export function cartShowsAddedCards(itemCount: number | null, added: number): boolean {
  return typeof itemCount === 'number' && itemCount > 0 && added > 0 && itemCount >= added;
}

/**
 * What the worker is allowed to do with an order after it has touched the cart.
 * pay: the cart count covers the cards and the address is on the order.
 * hold: cards are in the cart, so the next order must wait, but it is not ready to pay.
 * reject: the cart is empty or unreadable. Do not hold the queue.
 */
export function cartGate(input: {
  itemCount: number | null;
  cardsAdded: number;
  addressOnCart: boolean;
}): 'pay' | 'hold' | 'reject' {
  const count = input.itemCount;
  const hasItems = typeof count === 'number' && count > 0;
  if (!hasItems) return 'reject';
  if (input.cardsAdded > 0 && count < input.cardsAdded) return 'hold';
  if (!input.addressOnCart) return 'hold';
  return 'pay';
}

export function cardmarketQueueState(order: CardmarketQueueFields): CardmarketQueueState {
  if (order.cardmarketPaidAt) return 'paid';
  if (order.cardmarketPreparedAt) return 'ready';
  if (order.cardmarketLastError) return 'error';
  if (order.cardmarketQueuedAt) return order.cardmarketStartedAt ? 'running' : 'queued';
  return 'idle';
}

/**
 * A ready order holds the only Cardmarket cart, so the next order cannot start.
 * An empty cart must not hold it. An unreadable cart holds only when the address is already
 * on the order; otherwise the line would stick on a cart nobody can pay.
 */
export function shouldMarkCartReady(itemCount: number | null, addressSaved: boolean): boolean {
  if (itemCount === 0) return false;
  if (typeof itemCount === 'number' && itemCount > 0) return true;
  return addressSaved;
}

/**
 * The cart page said it was empty, and its overview is not still showing a price.
 * A count of 0 next to "157,93 €" is a half-loaded page, not an empty cart.
 */
export function cartIsConfirmedEmpty(itemCount: number | null, totalLabel: string | null): boolean {
  if (itemCount !== 0) return false;
  if (!totalLabel) return true;
  const money = totalLabel.match(/(\d[\d.]*)[.,](\d{2})\s*€/);
  if (!money) return true;
  const euros = Number(money[1]!.replace(/\./g, ''));
  const cents = Number(money[2]);
  return euros === 0 && cents === 0;
}

/** Article count from a cart page. "Amount of articles1" has no space. Unknown is -1, never 1. */
export function parseCartItemCount(text: string): number {
  const articles = text.match(/Amount of articles\s*(\d+)/i);
  if (articles) return Number.parseInt(articles[1]!, 10);
  const singles = text.match(/Singles\s*\((\d+)\)/i);
  if (singles) return Number.parseInt(singles[1]!, 10);
  if (/your shopping cart is empty/i.test(text)) return 0;
  return -1;
}

/** One cart line as reported by the worker (stored in Order.cardmarketResult). */
export type CardmarketResultLine = {
  itemId: string | null;
  cardName: string | null;
  productUrl: string | null;
  /** admin-url | set+number | set | set-approx | only-result | page-number */
  matchedBy: string | null;
  seller: string | null;
  itemLocation: string | null;
  salesCount: number | null;
  priceLabel: string | null;
  condition: string | null;
  language: string | null;
};

export type CardmarketResult = {
  cartUrl: string | null;
  game: string | null;
  shipTo: string | null;
  warnings: string[];
  lines: CardmarketResultLine[];
  cart: { itemCount: number | null; totalLabel: string | null };
};

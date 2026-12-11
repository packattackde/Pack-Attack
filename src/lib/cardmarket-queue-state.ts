/** Queue state of an order in the Cardmarket flow. Pure — shared by server code and the admin UI. */
export type CardmarketQueueState = 'idle' | 'queued' | 'running' | 'ready' | 'error' | 'paid';

export type CardmarketQueueFields = {
  cardmarketQueuedAt: Date | string | null;
  cardmarketStartedAt: Date | string | null;
  cardmarketPreparedAt: Date | string | null;
  cardmarketPaidAt: Date | string | null;
  cardmarketLastError: string | null;
};

export function cardmarketQueueState(order: CardmarketQueueFields): CardmarketQueueState {
  if (order.cardmarketPaidAt) return 'paid';
  if (order.cardmarketPreparedAt) return 'ready';
  if (order.cardmarketLastError) return 'error';
  if (order.cardmarketQueuedAt) return order.cardmarketStartedAt ? 'running' : 'queued';
  return 'idle';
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

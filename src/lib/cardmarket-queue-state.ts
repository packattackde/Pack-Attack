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
/** How many articles appeared between two cart reads. A typed amount is not a count. */
export function copiesLanded(before: number, after: number): number {
  if (!Number.isInteger(before) || !Number.isInteger(after)) return 0;
  if (before < 0 || after < 0 || after <= before) return 0;
  return after - before;
}

/**
 * Copies still missing from the cart. Null when the cart count was not read,
 * so a later step does not add a full extra set on top of an unknown cart.
 */
export function copiesStillNeeded(inCart: number, ordered: number): number | null {
  if (!Number.isInteger(inCart) || inCart < 0) return null;
  if (!Number.isInteger(ordered) || ordered < 1) return 0;
  return Math.max(0, ordered - inCart);
}

/**
 * Buy from the cheapest sellers until the order is filled. A seller who has
 * fewer copies than we ask for only contributes what they have.
 */
export function fillFromSellerStocks(stocks: number[], need: number): number {
  let left = Math.max(0, need);
  for (const stock of stocks) {
    if (left <= 0) break;
    const have = Number.isInteger(stock) && stock > 0 ? stock : 0;
    left -= Math.min(have, left);
  }
  return Math.max(0, need) - left;
}

/**
 * The live add loop: ask the next seller for what is still missing. A click that
 * adds nothing (sold out, or the amount box was ignored and the row is gone) moves
 * on. A click never counts for more than the copies still needed.
 */
/**
 * Cardmarket's new-buyer limit for one product. This is a fallback only:
 * when the message is absent, the agent keeps adding every copy itself.
 */
export function isProductCopyLimit(message: string): boolean {
  return /maximum amount of items you can add to your shopping cart for this product/i.test(message);
}

/** How many seller clicks a fill may use. Sold-out rows must not eat the copies still needed. */
export function copyAttemptLimit(sellerCount: number, copiesNeeded: number): number {
  const sellers = Number.isInteger(sellerCount) && sellerCount > 0 ? sellerCount : 0;
  const copies = Number.isInteger(copiesNeeded) && copiesNeeded > 0 ? copiesNeeded : 0;
  return sellers + copies + 2;
}

export function copiesFromSellerClicks(
  sellers: Array<{ seller: string; stock: number; perClick: number }>,
  need: number
): number {
  const rows = sellers.map((seller) => ({
    seller: seller.seller,
    stock: Number.isInteger(seller.stock) ? seller.stock : 0,
    perClick: Number.isInteger(seller.perClick) ? seller.perClick : 0,
  }));
  let left = Number.isInteger(need) && need > 0 ? need : 0;
  const wanted = left;
  const exhausted = new Set<string>();
  let guard = 0;
  while (left > 0 && guard < wanted + 3) {
    guard += 1;
    const seller = rows.find((row) => !exhausted.has(row.seller));
    if (!seller) break;
    const added = Math.min(Math.max(0, seller.perClick), Math.max(0, seller.stock), left);
    if (added < 1) {
      exhausted.add(seller.seller);
      continue;
    }
    seller.stock -= added;
    left -= added;
  }
  return wanted - left;
}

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
  /** How many cards the Pullforge order contains. A 1-of-10 cart is not ready to pay. */
  ordered?: number;
}): 'pay' | 'hold' | 'reject' {
  const count = input.itemCount;
  const hasItems = typeof count === 'number' && count > 0;
  if (!hasItems) return 'reject';
  if (input.cardsAdded > 0 && count < input.cardsAdded) return 'hold';
  if (typeof input.ordered === 'number' && input.ordered > 0 && count < input.ordered) return 'hold';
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

/**
 * Article count on the header cart link. The price comes first
 * ("Cart( 22,80 € )8"), so the last number that is not a price is the count.
 * No number left after the price is removed means the badge was not read (-1).
 */
export function parseHeaderCartCount(text: string): number {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return -1;
  const withoutPrices = flat
    .replace(/\d{1,3}(?:\.\d{3})*,\d{2}/g, ' ')
    .replace(/\d+\.\d{2}/g, ' ');
  const nums = withoutPrices.match(/\d+/g);
  if (!nums || nums.length === 0) return -1;
  const last = Number.parseInt(nums[nums.length - 1]!, 10);
  return Number.isInteger(last) ? last : -1;
}

/**
 * How many copies to send for one seller. Unknown stock stays at one copy,
 * which is the row's own default. A known stock never asks for more than it has.
 */
export function copiesToAsk(wanted: number, stock: number | null): number {
  const ask = Number.isInteger(wanted) && wanted > 0 ? wanted : 1;
  if (stock == null || !Number.isInteger(stock) || stock < 1) return 1;
  return Math.min(ask, stock);
}

export type AddReply = {
  /** ok: resultsCode generalOK. error: Cardmarket refused. unknown: the cart page decides. */
  verdict: 'ok' | 'error' | 'unknown';
  message: string;
};

function decodeCardmarketField(value: string): string {
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) || trimmed.length < 4 || trimmed.length % 4 !== 0) {
    return trimmed;
  }
  try {
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
    if (decoded && !decoded.includes('\0') && /[A-Za-z]/.test(decoded)) return decoded;
  } catch {
    /* the tag was plain text */
  }
  return trimmed;
}

function tagValue(xml: string, name: string): string {
  const match = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i'));
  return match?.[1]?.trim() ?? '';
}

/**
 * Cardmarket's add reply. Success is resultsCode generalOK. A refusal is
 * resultType error, or any other resultsCode. The message is the decoded
 * systemMessage (the new-buyer limit is in there). No verdict leaves the
 * decision to the cart page.
 */
export function parseAddReply(xml: string): AddReply {
  const resultsCode = decodeCardmarketField(tagValue(xml, 'resultsCode'));
  const resultType = decodeCardmarketField(tagValue(xml, 'resultType'));
  const systemMessage = decodeCardmarketField(tagValue(xml, 'systemMessage'))
    .replace(/<[^>]+>/g, ' ')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
  const type = resultType.trim().toLowerCase();
  const code = resultsCode.trim();
  if (type === 'error' || (code && code !== 'generalOK')) {
    return { verdict: 'error', message: systemMessage || code || resultType };
  }
  if (code === 'generalOK') return { verdict: 'ok', message: systemMessage };
  return { verdict: 'unknown', message: systemMessage };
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

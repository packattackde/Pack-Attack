import {
  CardmarketLoginRequiredError,
  type CardmarketBrowserFulfillment,
} from './fulfillment';
import { CardmarketBotCheckError } from './bot-guard';
import type { ShippingAddressInput } from './types';
import { cardmarketShoppingCartUrl } from './links';
import { assertSingleCardmarketGameForLines } from './cardmarket-game';
import { resolveShipToForCardmarket } from './ship-to';
import {
  cartShowsAddedCards,
  copiesLanded,
  copiesStillNeeded,
  copyAttemptLimit,
  isProductCopyLimit,
} from '../cardmarket-queue-state';
import {
  CARDMARKET_SHIPPING_PER_SELLER_EUR,
  cardmarketLanguageName,
  confirmedOfferPlan,
  sellerKey,
  type ParsedListing,
} from './seller-rules';

export type PullforgeOrderLine = {
  /** OrderItem id (absent in old callers that only know the name). */
  itemId?: string;
  cardName: string;
  /** Pullforge `CardGame` value; decides which Cardmarket catalogue is searched. */
  sourceGame?: string | null;
  setName?: string | null;
  setCode?: string | null;
  collectorNumber?: string | null;
  /** Printing language (Cardmarket name or Scryfall code). Missing means English. */
  language?: string | null;
  /** Admin-chosen Cardmarket product page; skips the search. */
  cardmarketProductUrl?: string | null;
};

export type PullforgeOrderShipment = {
  orderId: string;
  shipping: ShippingAddressInput;
  items: PullforgeOrderLine[];
};

export type PreparedCartLine = {
  itemId?: string;
  cardName: string;
  productUrl?: string;
  /** How the printing was identified: admin-url | set+number | set | set-approx | only-result | page-number. */
  matchedBy?: string;
  seller: string | null;
  itemLocation?: string | null;
  salesCount: number | null;
  priceLabel: string | null;
  condition?: string | null;
  language?: string | null;
};

export type PreparePullforgeOrderResult = {
  cartUrl: string;
  game: string;
  lines: PreparedCartLine[];
  /** Things the admin must look at before paying (e.g. ship-to not set automatically). */
  warnings: string[];
  shipTo: 'customer' | 'warehouse' | 'manual';
  /** True only after the cart page itself showed this order's address. */
  addressOnCart: boolean;
  cart: Awaited<ReturnType<CardmarketBrowserFulfillment['getCartSummary']>>;
};

export type PreparePullforgeOrderOptions = {
  /**
   * `true` (default, PC scripts): use the interactive login helper, which may open the login page
   * and wait for a person. `false` (queue worker): only check, and fail with a typed error.
   */
  interactiveLogin?: boolean;
  /**
   * The cart already holds part of this order. Add only the missing copies.
   * Used when a 10-card order stopped after the first copy.
   */
  topUp?: boolean;
};

/** Same printing: one search and one add, however many copies the order asks for. */
export function printingKey(item: PullforgeOrderLine): string {
  return [
    item.cardName,
    item.setName ?? '',
    item.setCode ?? '',
    item.collectorNumber ?? '',
    item.language ?? '',
    item.sourceGame ?? '',
  ]
    .join('\n')
    .toLowerCase();
}

function productUrl(item: PullforgeOrderLine): string {
  return (item.cardmarketProductUrl ?? '').trim().toLowerCase();
}

/** A saved product URL and a blank one are the same card. Two different URLs are not. */
function sameProductUrl(a: PullforgeOrderLine, b: PullforgeOrderLine): boolean {
  const left = productUrl(a);
  const right = productUrl(b);
  if (!left || !right) return true;
  return left === right;
}

export function groupIdenticalPrintings<T extends PullforgeOrderLine>(
  items: T[]
): Array<{ item: T; copies: T[] }> {
  const groups: Array<{ item: T; copies: T[] }> = [];
  for (const item of items) {
    const key = printingKey(item);
    const found = groups.find((group) => printingKey(group.item) === key && sameProductUrl(group.item, item));
    if (found) {
      found.copies.push(item);
      // One copy already has the Cardmarket page from the last add. Use that page for the rest.
      if (!productUrl(found.item) && productUrl(item)) found.item = item;
    } else {
      groups.push({ item, copies: [item] });
    }
  }
  return groups;
}

function lineLabel(item: PullforgeOrderLine): string {
  const set = [item.setName, item.collectorNumber ? `#${item.collectorNumber}` : null]
    .filter(Boolean)
    .join(' ');
  return set ? `${item.cardName} [${set}]` : item.cardName;
}

/** One Pullforge order → one MKM cart (empty first, add all lines, one ship-to). Never checks out. */
export async function preparePullforgeOrderInCardmarket(
  fulfillment: CardmarketBrowserFulfillment,
  order: PullforgeOrderShipment,
  options: PreparePullforgeOrderOptions = {}
): Promise<PreparePullforgeOrderResult> {
  if (order.items.length === 0) {
    throw new Error('Order has no items');
  }

  // Everything that can fail without touching Cardmarket comes first.
  const game = assertSingleCardmarketGameForLines(order.items);
  const shipTo = resolveShipToForCardmarket(order.shipping);

  if (options.interactiveLogin === false) {
    const session = await fulfillment.checkSession({ navigate: true });
    if (session.state === 'bot_check') throw new CardmarketBotCheckError();
    if (session.state === 'needs_login') throw new CardmarketLoginRequiredError();
  } else {
    await fulfillment.ensureLoggedIn();
  }
  const warnings: string[] = [];
  // A cart that already has cards belongs to the person who pays. Never clear it.
  const existing = await fulfillment.getCartSummary(game);
  const samePrinting = groupIdenticalPrintings(order.items).length === 1;
  const shortfall = copiesStillNeeded(
    existing.itemCount < 0 ? -1 : existing.itemCount,
    order.items.length
  );
  if (existing.itemCount > 0 && !options.topUp) {
    throw new Error(
      `The Cardmarket cart already has ${existing.itemCount} item(s). They were left in place and this order was not added. Pay or finish that cart, then retry.`
    );
  }
  if (options.topUp && shortfall == null) {
    throw new Error('The cart could not be read, so the missing copies were not added.');
  }
  if (options.topUp && !samePrinting) {
    throw new Error(
      `The cart already has ${existing.itemCount} item(s) and the missing copies of this order cannot be told apart. They were left in place.`
    );
  }
  if (options.topUp && shortfall === 0) {
    // Every copy is already in the cart. Do not add more.
  }


  const lines: PreparedCartLine[] = [];
  const skipAdds = options.topUp && shortfall === 0;
  try {
    const groups = groupIdenticalPrintings(order.items);
    if (skipAdds) {
      // The cart already has every copy. Fall through to the address and the cart check.
    } else {
    // Shipping is per seller, not per copy. Ten of one card is one seller, not ten searches.
    // One copy can stop at the cheapest page. Several copies have to keep reading, or the
    // second page of sellers is never offered and the cart stops short.
    const copiesNeeded = groups.reduce((sum, group) => sum + group.copies.length, 0);
    const extraEur = Math.max(
      CARDMARKET_SHIPPING_PER_SELLER_EUR * Math.max(0, groups.length - 1),
      copiesNeeded > 1 ? 100 : 0
    );
    const opened: Array<{
      item: (typeof order.items)[number];
      copies: typeof order.items;
      productUrl: string;
      matchedBy: string;
      listings: ParsedListing[];
    }> = [];

    for (const group of groups) {
      const item = group.item;
      try {
        const found = await fulfillment.listPrintingOffers(
          {
            cardName: item.cardName,
            setName: item.setName,
            setCode: item.setCode,
            collectorNumber: item.collectorNumber,
            productUrl: item.cardmarketProductUrl,
          },
          game,
          extraEur,
          item.language
        );
        if (found.listings.length === 0) {
          throw new Error(
            'No buyable listing from a German seller with enough sales in Near Mint or better.'
          );
        }
        opened.push({
          item,
          copies: group.copies,
          productUrl: found.productUrl,
          matchedBy: found.matchedBy,
          listings: found.listings,
        });
      } catch (error) {
        if (error instanceof Error && !(error instanceof CardmarketBotCheckError)) {
          error.message = `${lineLabel(item)}: ${error.message}`;
        }
        throw error;
      }
    }

    // The offers were just read. The click checks the seller and the price again.
    // Opening every product a second time is what pushed a multi-copy order past the time limit.
    const plan = confirmedOfferPlan(opened.map((row) => row.listings));
    // Running total from the cart page. A later card must not treat the earlier cards as its own.
    let cartCount = options.topUp && existing.itemCount > 0 ? existing.itemCount : 0;

    for (let i = 0; i < opened.length; i++) {
      const row = opened[i]!;
      const item = row.item;
      const wantedCopies = options.topUp ? (shortfall ?? row.copies.length) : row.copies.length;
      const preferred = sellerKey(plan[i]?.seller);
      const offers = [...row.listings].sort((a, b) => {
        const aPreferred = sellerKey(a.seller) === preferred ? 0 : 1;
        const bPreferred = sellerKey(b.seller) === preferred ? 0 : 1;
        if (aPreferred !== bPreferred) return aPreferred - bPreferred;
        return (a.priceEur ?? Number.POSITIVE_INFINITY) - (b.priceEur ?? Number.POSITIVE_INFINITY);
      });
      const exhausted = new Set<string>();
      let need = wantedCopies;
      let guard = 0;
      let rescrapes = 0;
      try {
        // A sold-out seller still costs one try. The limit has to cover every seller on the
        // page, not just the copies still missing, or a 2-card remainder stops on the sellers
        // who already sold their copy.
        while (need > 0 && guard < copyAttemptLimit(offers.length, wantedCopies)) {
          guard += 1;
          const offer = offers.find((listing) => !exhausted.has(sellerKey(listing.seller)));
          if (!offer) {
            // Buying the cheap copies drops them off the page. The next sellers move up.
            if (rescrapes < 3) {
              rescrapes += 1;
              const fresh = await fulfillment.reloadPrintingOffers(row.productUrl, extraEur, item.language);
              const known = new Set(offers.map((listing) => sellerKey(listing.seller)));
              let foundNew = false;
              for (const listing of fresh) {
                const key = sellerKey(listing.seller);
                if (!key || known.has(key)) continue;
                offers.push(listing);
                known.add(key);
                foundNew = true;
              }
              if (foundNew) continue;
            }
            throw new Error(
              `Only ${wantedCopies - need} of ${wantedCopies} copies could be added. No further seller had the rest at the rules.`
            );
          }
          const before = cartCount;
          let added: Awaited<ReturnType<CardmarketBrowserFulfillment['addPlannedListing']>>;
          try {
            added = await fulfillment.addPlannedListing(row.productUrl, offer, item.language, need);
          } catch (error) {
            if (error instanceof CardmarketBotCheckError) throw error;
            if (error instanceof Error && isProductCopyLimit(error.message)) throw error;
            exhausted.add(sellerKey(offer.seller));
            continue;
          }
          const cart = await fulfillment.getCartSummary(game, { reload: true });
          if (typeof cart.itemCount !== 'number' || cart.itemCount < 0) {
            throw new Error(
              'The cart could not be read after the add, so no further copies were added.'
            );
          }
          const landed = copiesLanded(before, cart.itemCount);
          if (landed < 1) {
            exhausted.add(sellerKey(offer.seller));
            continue;
          }
          const take = Math.min(landed, need);
          const start = row.copies.length - need;
          for (const copy of row.copies.slice(start, start + take)) {
            lines.push({
              itemId: copy.itemId,
              cardName: copy.cardName,
              productUrl: row.productUrl,
              matchedBy: row.matchedBy,
              seller: added.seller,
              itemLocation: added.itemLocation,
              salesCount: added.salesCount,
              priceLabel: added.priceLabel,
              condition: added.condition ?? null,
              language: added.language ?? null,
            });
          }
          need -= take;
          cartCount = cart.itemCount;
        }
        if (need > 0) {
          throw new Error(
            `The cart has ${cartCount} of the ${order.items.length} cards in this order. The rest were not added.`
          );
        }
        if (exhausted.size > 0) {
          warnings.push(
            `${lineLabel(item)}: one seller did not have all ${wantedCopies} copies, so the rest were taken from other sellers.`
          );
        }
      } catch (error) {
        if (error instanceof Error && !(error instanceof CardmarketBotCheckError)) {
          error.message = `${lineLabel(item)}: ${error.message}`;
        }
        throw error;
      }
    }
    }

    if (shipTo.mode === 'manual') {
      warnings.push(`Ship-to was NOT set on Cardmarket. ${shipTo.reason}`);
    } else {
      if (shipTo.mode === 'warehouse') {
        warnings.push(
          `Cart ships to the warehouse address (${shipTo.mkmAddress.city}), not to the customer in ${shipTo.customer.country}.`
        );
      }
      await fulfillment.setCartShippingAddress(shipTo.mkmAddress, game);
    }

    // Open the cart and read it. A click on "add" is not proof the card is in there.
    const cart = await fulfillment.getCartSummary(game);
    if (!cartShowsAddedCards(cart.itemCount, order.items.length)) {
      const shown =
        typeof cart.itemCount === 'number' && cart.itemCount >= 0
          ? `the cart shows ${cart.itemCount}`
          : 'the cart did not show an article count';
      throw new Error(
        `The cart was checked after the add and does not contain the ${order.items.length} card(s) (${shown}).`
      );
    }

    return {
      cartUrl: cardmarketShoppingCartUrl({ game }),
      game,
      lines,
      warnings,
      shipTo: shipTo.mode,
      addressOnCart: shipTo.mode !== 'manual',
      cart,
    };
  } catch (error) {
    // A short cart is not a finished order. One copy of a ten-card order used to land here
    // and get reported as done, with the address blamed for the missing nine.
    if (error instanceof CardmarketBotCheckError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    let cart;
    try {
      cart = await fulfillment.getCartSummary(game);
    } catch {
      throw error;
    }
    if (!cartShowsAddedCards(cart.itemCount, order.items.length)) {
      throw error;
    }
    warnings.push(
      `All ${order.items.length} cards are in the cart. The address is not on the order (${detail}). The order holds the queue until the address is on the cart or the cart is empty.`
    );
    return {
      cartUrl: cardmarketShoppingCartUrl({ game }),
      game,
      lines,
      warnings,
      shipTo: 'manual',
      addressOnCart: false,
      cart,
    };
  }
}

export function pullforgeOrderToShipment(order: {
  id: string;
  shippingName: string;
  shippingAddress: string;
  shippingCity: string;
  shippingZip: string;
  shippingCountry: string;
  items: Array<{
    id?: string;
    cardName: string;
    sourceGame?: string | null;
    setName?: string | null;
    setCode?: string | null;
    collectorNumber?: string | null;
    language?: string | null;
    cardmarketProductUrl?: string | null;
  }>;
}): PullforgeOrderShipment {
  return {
    orderId: order.id,
    shipping: {
      name: order.shippingName,
      street: order.shippingAddress,
      city: order.shippingCity,
      zip: order.shippingZip,
      country: order.shippingCountry,
    },
    items: order.items.map((i) => ({
      itemId: i.id,
      cardName: i.cardName,
      sourceGame: i.sourceGame ?? null,
      setName: i.setName ?? null,
      setCode: i.setCode ?? null,
      collectorNumber: i.collectorNumber ?? null,
      language: i.language ?? null,
      cardmarketProductUrl: i.cardmarketProductUrl ?? null,
    })),
  };
}

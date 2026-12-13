import {
  CardmarketLoginRequiredError,
  type CardmarketBrowserFulfillment,
} from './fulfillment';
import { CardmarketBotCheckError } from './bot-guard';
import type { ShippingAddressInput } from './types';
import { cardmarketShoppingCartUrl } from './links';
import { assertSingleCardmarketGameForLines } from './cardmarket-game';
import { resolveShipToForCardmarket } from './ship-to';

export type PullforgeOrderLine = {
  /** OrderItem id (absent in old callers that only know the name). */
  itemId?: string;
  cardName: string;
  /** Pullforge `CardGame` value; decides which Cardmarket catalogue is searched. */
  sourceGame?: string | null;
  setName?: string | null;
  setCode?: string | null;
  collectorNumber?: string | null;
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
  cart: Awaited<ReturnType<CardmarketBrowserFulfillment['getCartSummary']>>;
};

export type PreparePullforgeOrderOptions = {
  /**
   * `true` (default, PC scripts): use the interactive login helper, which may open the login page
   * and wait for a person. `false` (queue worker): only check, and fail with a typed error.
   */
  interactiveLogin?: boolean;
};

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
  await fulfillment.emptyCart(game);

  const warnings: string[] = [];
  const lines: PreparedCartLine[] = [];
  try {
    for (const item of order.items) {
      try {
        const added = await fulfillment.addPrinting(
          {
            cardName: item.cardName,
            setName: item.setName,
            setCode: item.setCode,
            collectorNumber: item.collectorNumber,
            productUrl: item.cardmarketProductUrl,
          },
          game
        );
        if (added.matchedBy === 'set-approx') {
          warnings.push(
            `${lineLabel(item)}: the set name only matched approximately — check the printing in the cart (${added.productUrl}).`
          );
        } else if (added.matchedBy === 'only-result') {
          warnings.push(
            `${lineLabel(item)}: no set stored on this order line; took the only Cardmarket result (${added.productUrl}).`
          );
        }
        if (added.selectedListing.condition == null || added.selectedListing.language == null) {
          warnings.push(
            `${lineLabel(item)}: could not read condition/language from the listing row — check them in the cart.`
          );
        }
        lines.push({
          itemId: item.itemId,
          cardName: item.cardName,
          productUrl: added.productUrl,
          matchedBy: added.matchedBy,
          seller: added.selectedListing.seller,
          itemLocation: added.selectedListing.itemLocation,
          salesCount: added.selectedListing.salesCount,
          priceLabel: added.selectedListing.priceLabel,
          condition: added.selectedListing.condition ?? null,
          language: added.selectedListing.language ?? null,
        });
      } catch (error) {
        if (error instanceof Error && !(error instanceof CardmarketBotCheckError)) {
          error.message = `${lineLabel(item)}: ${error.message}`;
        }
        throw error;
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

    const cart = await fulfillment.getCartSummary(game);
    if (cart.itemCount < order.items.length) {
      throw new Error(
        `Cardmarket cart has ${cart.itemCount} item(s) but the order has ${order.items.length}.`
      );
    }

    return {
      cartUrl: cardmarketShoppingCartUrl({ game }),
      game,
      lines,
      warnings,
      shipTo: shipTo.mode,
      cart,
    };
  } catch (error) {
    // Cards are already in the cart: do not empty it. The human checks and pays.
    // A later address click must not throw that work away.
    if (lines.length > 0 && !(error instanceof CardmarketBotCheckError)) {
      const detail = error instanceof Error ? error.message : String(error);
      warnings.push(
        `Cards are in the cart. The address step did not finish (${detail}). Check the address, then pay.`
      );
      const cart = await fulfillment.getCartSummary(game).catch(() => ({
        itemCount: lines.length,
        totalLabel: null,
        url: cardmarketShoppingCartUrl({ game }),
      }));
      return {
        cartUrl: cardmarketShoppingCartUrl({ game }),
        game,
        lines,
        warnings,
        shipTo: 'manual',
        cart,
      };
    }
    // Nothing was added. Drop a partial cart so the next order does not inherit it.
    if (!(error instanceof CardmarketBotCheckError)) {
      await fulfillment.emptyCart(game).catch(() => undefined);
    }
    throw error;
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
      cardmarketProductUrl: i.cardmarketProductUrl ?? null,
    })),
  };
}

import {
  CardmarketLoginRequiredError,
  type CardmarketBrowserFulfillment,
} from './fulfillment';
import { CardmarketBotCheckError } from './bot-guard';
import type { ShippingAddressInput } from './types';
import { cardmarketShoppingCartUrl } from './links';
import { assertSingleCardmarketGameForLines } from './cardmarket-game';
import { resolveShipToForCardmarket } from './ship-to';
import { cartShowsAddedCards } from '../cardmarket-queue-state';
import {
  CARDMARKET_SHIPPING_PER_SELLER_EUR,
  cardmarketLanguageName,
  confirmedOfferPlan,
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
};

/** Same printing: one search and one add, however many copies the order asks for. */
export function printingKey(item: PullforgeOrderLine): string {
  return [
    item.cardName,
    item.setName ?? '',
    item.setCode ?? '',
    item.collectorNumber ?? '',
    item.language ?? '',
    item.cardmarketProductUrl ?? '',
    item.sourceGame ?? '',
  ]
    .join('\n')
    .toLowerCase();
}

export function groupIdenticalPrintings<T extends PullforgeOrderLine>(
  items: T[]
): Array<{ item: T; copies: T[] }> {
  const groups: Array<{ item: T; copies: T[] }> = [];
  for (const item of items) {
    const key = printingKey(item);
    const found = groups.find((group) => printingKey(group.item) === key);
    if (found) found.copies.push(item);
    else groups.push({ item, copies: [item] });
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
  if (existing.itemCount > 0) {
    throw new Error(
      `The Cardmarket cart already has ${existing.itemCount} item(s). They were left in place and this order was not added. Pay or finish that cart, then retry.`
    );
  }


  const lines: PreparedCartLine[] = [];
  try {
    const groups = groupIdenticalPrintings(order.items);
    // Shipping is per seller, not per copy. Ten of one card is one seller, not ten searches.
    const extraEur = CARDMARKET_SHIPPING_PER_SELLER_EUR * Math.max(0, groups.length - 1);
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

    for (let i = 0; i < opened.length; i++) {
      const row = opened[i]!;
      const pick = plan[i]!;
      const item = row.item;
      try {
        const added = await fulfillment.addPlannedListing(
          row.productUrl,
          pick,
          item.language,
          row.copies.length
        );
        const got = Math.max(0, Math.min(added.copiesAdded, row.copies.length));
        for (const copy of row.copies.slice(0, got)) {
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
        if (got < row.copies.length) {
          throw new Error(
            `Only ${got} of ${row.copies.length} copies could be added from ${added.seller ?? 'the chosen seller'}.`
          );
        }
        const cheapest = row.listings.reduce(
          (min, listing) => Math.min(min, listing.priceEur ?? Number.POSITIVE_INFINITY),
          Number.POSITIVE_INFINITY
        );
        if (row.matchedBy === 'set-approx') {
          warnings.push(
            `${lineLabel(item)}: the set name only matched approximately — check the printing in the cart (${row.productUrl}).`
          );
        } else if (row.matchedBy === 'only-result') {
          warnings.push(
            `${lineLabel(item)}: no set stored on this order line; took the only Cardmarket result (${row.productUrl}).`
          );
        }
        if (added.condition == null || added.language == null) {
          warnings.push(
            `${lineLabel(item)}: could not read condition/language from the listing row — check them in the cart.`
          );
        }
        const wantedLanguage = cardmarketLanguageName(item.language);
        if (added.language && added.language.toLowerCase() !== wantedLanguage.toLowerCase()) {
          warnings.push(
            `${lineLabel(item)}: wanted ${wantedLanguage} but the listing row reads ${added.language}. Check the cart.`
          );
        }
        if ((added.priceEur ?? 0) > cheapest + 0.02) {
          warnings.push(
            `${lineLabel(item)}: paying ${added.priceLabel} at ${added.seller} because shipping is ${CARDMARKET_SHIPPING_PER_SELLER_EUR} € per seller and this seller has another card from the order.`
          );
        }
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
    // Cards are already in the cart: do not empty it, and do not drop the hold.
    // A partial fill used to report a plain error, so the cart had cards and no order owned
    // them. Every later order then waited forever.
    if (lines.length > 0 && !(error instanceof CardmarketBotCheckError)) {
      const detail = error instanceof Error ? error.message : String(error);
      let cart;
      try {
        cart = await fulfillment.getCartSummary(game);
      } catch {
        throw error;
      }
      // Empty or unreadable: do not mark the order ready. A ready order holds the queue.
      if (!cartShowsAddedCards(cart.itemCount, 1)) throw error;
      const cartCheckFailed = detail.startsWith('The cart was checked after the add');
      if (cartShowsAddedCards(cart.itemCount, lines.length) && cartCheckFailed) {
        return {
          cartUrl: cardmarketShoppingCartUrl({ game }),
          game,
          lines,
          warnings,
          shipTo: shipTo.mode,
          addressOnCart: shipTo.mode !== 'manual',
          cart,
        };
      }
      warnings.push(
        cartShowsAddedCards(cart.itemCount, lines.length)
          ? `Cards are in the cart. The address is not on the order (${detail}). The order holds the queue until the address is on the cart or the cart is empty.`
          : `The cart was checked and shows ${cart.itemCount} article(s). ${detail}`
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

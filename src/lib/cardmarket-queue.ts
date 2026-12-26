/**
 * Cardmarket fulfillment queue, stored on the Order row.
 *
 *   admin "Send to Cardmarket" → queued → worker claims → running → ready (cart filled, unpaid)
 *                                                               ↘ error (reason stored on the order)
 *   An admin send is the order to add, including when this order was already placed once.
 *   After the cart and address are saved, that success is recorded and the worker leaves it there.
 *   Mark paid on Pullforge → the order is done and does not hold the cart for the next order.
 *
 * There is one Cardmarket account and therefore one cart. The worker never empties it.
 * While an order is `ready` and unpaid, the worker does not start another one.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { deleteCardmarketInvoice } from '@/lib/cardmarket-invoice-store';
import { cardmarketShoppingCartUrl } from '@/lib/cardmarket-browser/links';
import { assertSingleCardmarketGameForLines } from '@/lib/cardmarket-browser/cardmarket-game';

export { cardmarketQueueState, type CardmarketQueueState } from '@/lib/cardmarket-queue-state';

/** A claim older than this is a worker that died mid-job (a job itself is cut off after 8 minutes). */
export const CARDMARKET_STALE_CLAIM_MS = 20 * 60_000;
/** The worker reports every ~20 s; after this long without a report it counts as offline. */
export const CARDMARKET_WORKER_OFFLINE_MS = 90_000;

/** Order whose filled, unpaid cart occupies the Cardmarket account. */
const CART_BLOCKER_WHERE: Prisma.OrderWhereInput = {
  status: 'PROCESSING',
  fulfillmentChannel: 'CARDMARKET',
  cardmarketPreparedAt: { not: null },
  cardmarketPaidAt: null,
};

const WAITING_WHERE: Prisma.OrderWhereInput = {
  status: { in: ['PENDING', 'PROCESSING'] },
  assignedShopId: null,
  cardmarketQueuedAt: { not: null },
  cardmarketStartedAt: null,
  cardmarketPreparedAt: null,
  cardmarketPaidAt: null,
  cardmarketLastError: null,
  // A saved result means the worker already placed this order once. Send to Cardmarket clears it,
  // and that admin send is the order to add.
  cardmarketResult: { equals: Prisma.DbNull },
};

export async function findCardmarketCartBlocker(excludeOrderId?: string) {
  return prisma.order.findFirst({
    where: excludeOrderId ? { ...CART_BLOCKER_WHERE, id: { not: excludeOrderId } } : CART_BLOCKER_WHERE,
    orderBy: { cardmarketPreparedAt: 'asc' },
    select: {
      id: true,
      shippingName: true,
      shippingAddress: true,
      shippingCity: true,
      shippingZip: true,
      shippingCountry: true,
      cardmarketPreparedAt: true,
      cardmarketLastError: true,
      items: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          cardName: true,
          sourceGame: true,
          setName: true,
          setCode: true,
          collectorNumber: true,
          language: true,
          cardmarketProductUrl: true,
        },
      },
    },
  });
}

/**
 * The cart was filled once and a person has since emptied it. Drop the hold so the line can move.
 * This order is not put back on the queue and it is not added again.
 */
export async function releaseEmptyCartHold(orderId: string): Promise<boolean> {
  const res = await prisma.order.updateMany({
    where: { ...CART_BLOCKER_WHERE, id: orderId },
    data: {
      cardmarketPreparedAt: null,
      cardmarketStartedAt: null,
      cardmarketLastError:
        'Already added to the cart once, with the address. The cart is empty now, so it was not added again.',
    },
  });
  return res.count === 1;
}

export async function countQueuedCardmarketOrders(): Promise<number> {
  return prisma.order.count({ where: WAITING_WHERE });
}

/** A claimed job whose worker went away: record that on the order instead of silently re-running it. */
export async function failStaleCardmarketClaims(now = new Date()): Promise<number> {
  const res = await prisma.order.updateMany({
    where: {
      cardmarketStartedAt: { lt: new Date(now.getTime() - CARDMARKET_STALE_CLAIM_MS) },
      cardmarketPreparedAt: null,
      cardmarketLastError: null,
    },
    data: {
      cardmarketStartedAt: null,
      cardmarketLastError:
        'The worker stopped while filling the cart and never reported back. Check the Cardmarket cart, then click Retry.',
    },
  });
  return res.count;
}

export type CardmarketJob = {
  orderId: string;
  /** Identifies this claim; the result must send it back so a reset/re-queued order is not overwritten. */
  claimedAt: string;
  shipment: {
    orderId: string;
    shipping: { name: string; street: string; city: string; zip: string; country: string };
    items: Array<{
      itemId: string;
      cardName: string;
      sourceGame: string | null;
      setName: string | null;
      setCode: string | null;
      collectorNumber: string | null;
      language: string | null;
      cardmarketProductUrl: string | null;
    }>;
  };
};

/**
 * Hand the oldest waiting order to the worker. Returns null when nothing is waiting or the cart
 * is occupied by an unpaid order.
 */
export async function claimNextCardmarketJob(now = new Date()): Promise<CardmarketJob | null> {
  if (await findCardmarketCartBlocker()) return null;

  const running = await prisma.order.findFirst({
    where: {
      cardmarketStartedAt: { not: null },
      cardmarketPreparedAt: null,
      cardmarketLastError: null,
    },
    select: { id: true },
  });
  if (running) return null;

  const next = await prisma.order.findFirst({
    where: WAITING_WHERE,
    orderBy: { cardmarketQueuedAt: 'asc' },
    include: { items: { orderBy: { createdAt: 'asc' } } },
  });
  if (!next) return null;

  const claimed = await prisma.order.updateMany({
    where: { ...WAITING_WHERE, id: next.id },
    data: { cardmarketStartedAt: now },
  });
  if (claimed.count !== 1) return null;

  return {
    orderId: next.id,
    claimedAt: now.toISOString(),
    shipment: {
      orderId: next.id,
      shipping: {
        name: next.shippingName,
        street: next.shippingAddress,
        city: next.shippingCity,
        zip: next.shippingZip,
        country: next.shippingCountry,
      },
      items: next.items.map((i) => ({
        itemId: i.id,
        cardName: i.cardName,
        sourceGame: i.sourceGame,
        setName: i.setName,
        setCode: i.setCode,
        collectorNumber: i.collectorNumber,
        language: i.language,
        cardmarketProductUrl: i.cardmarketProductUrl,
      })),
    },
  };
}

/** Cart URL for an order (the game segment only decides which Cardmarket section opens). */
export function cardmarketCartUrlForItems(
  items: Array<{ cardName: string; sourceGame?: string | null; cardmarketProductUrl?: string | null }>
): string {
  try {
    return cardmarketShoppingCartUrl({ game: assertSingleCardmarketGameForLines(items) });
  } catch {
    return cardmarketShoppingCartUrl();
  }
}

export async function getCardmarketWorkerSnapshot(now = new Date()) {
  const [status, blocker, queued] = await Promise.all([
    prisma.cardmarketWorkerStatus.findUnique({ where: { id: 'default' } }),
    findCardmarketCartBlocker(),
    countQueuedCardmarketOrders(),
  ]);
  const online =
    !!status && now.getTime() - status.lastSeenAt.getTime() < CARDMARKET_WORKER_OFFLINE_MS;
  return {
    online,
    state: status?.state ?? null,
    message: status?.message ?? null,
    host: status?.host ?? null,
    loggedIn: online && !!status?.loggedIn,
    username: status?.username ?? null,
    lastSeenAt: status?.lastSeenAt.toISOString() ?? null,
    queued,
    blockedBy: blocker
      ? {
          orderId: blocker.id,
          shippingName: blocker.shippingName,
          preparedAt: blocker.cardmarketPreparedAt?.toISOString() ?? null,
        }
      : null,
  };
}

export type CardmarketWorkerSnapshot = Awaited<ReturnType<typeof getCardmarketWorkerSnapshot>>;

export type CardmarketAdminTarget = 'idle' | 'queued' | 'ready' | 'paid';

/**
 * Admin moves an order between Cardmarket states. Works from any current state, including paid
 * and while the worker is filling. The Cardmarket cart is not emptied and nothing is paid.
 * A queued order is what the worker adds. Paid does not hold the line.
 */
export async function setCardmarketAdminState(
  orderId: string,
  to: CardmarketAdminTarget
): Promise<{ ok: true; state: CardmarketAdminTarget } | { ok: false; status: number; error: string }> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      assignedShopId: true,
      fulfillmentChannel: true,
      cardmarketQueuedAt: true,
      cardmarketPreparedAt: true,
      items: { select: { id: true } },
    },
  });
  if (!order) return { ok: false, status: 404, error: 'Order not found' };

  if (to === 'queued') {
    if (order.assignedShopId) {
      return {
        ok: false,
        status: 400,
        error: 'Order is assigned to a shop. Unassign it before sending it to Cardmarket.',
      };
    }
    if (order.items.length === 0) {
      return { ok: false, status: 400, error: 'Order has no items' };
    }
    await prisma.$transaction([
      prisma.orderItem.updateMany({
        where: { orderId },
        data: { cardmarketBuyStatus: null, cardmarketBoughtAt: null },
      }),
      prisma.order.update({
        where: { id: orderId },
        data: {
          status: order.status === 'PENDING' ? 'PROCESSING' : order.status,
          fulfillmentChannel: 'CARDMARKET',
          cardmarketQueuedAt: new Date(),
          cardmarketStartedAt: null,
          cardmarketPreparedAt: null,
          cardmarketPaidAt: null,
          cardmarketLastError: null,
          cardmarketResult: Prisma.DbNull,
          cardmarketClaimedById: null,
          cardmarketClaimedByName: null,
          cardmarketClaimedAt: null,
        },
      }),
    ]);
    return { ok: true, state: 'queued' };
  }

  if (to === 'idle') {
    const existing = await prisma.order.findUnique({
      where: { id: orderId },
      select: { cardmarketInvoiceFile: true },
    });
    await deleteCardmarketInvoice(existing?.cardmarketInvoiceFile);
    const wasCardmarketProcessing =
      order.status === 'PROCESSING' && order.fulfillmentChannel === 'CARDMARKET';
    await prisma.$transaction([
      prisma.orderItem.updateMany({
        where: { orderId },
        data: { cardmarketBuyStatus: null, cardmarketBoughtAt: null },
      }),
      prisma.order.update({
        where: { id: orderId },
        data: {
          ...(wasCardmarketProcessing ? { status: 'PENDING' as const } : {}),
          ...(order.fulfillmentChannel === 'CARDMARKET' ? { fulfillmentChannel: null } : {}),
          cardmarketQueuedAt: null,
          cardmarketStartedAt: null,
          cardmarketPreparedAt: null,
          cardmarketPaidAt: null,
          cardmarketLastError: null,
          cardmarketResult: Prisma.DbNull,
          cardmarketClaimedById: null,
          cardmarketClaimedByName: null,
          cardmarketClaimedAt: null,
          cardmarketInvoiceFile: null,
          cardmarketInvoiceName: null,
          cardmarketInvoiceUploadedAt: null,
        },
      }),
    ]);
    return { ok: true, state: 'idle' };
  }

  if (to === 'ready') {
    const lines = await prisma.orderItem.findMany({
      where: { orderId },
      select: { cardmarketBuyStatus: true },
    });
    if (!lines.length || lines.some((line) => line.cardmarketBuyStatus !== 'bought')) {
      return { ok: false, status: 400, error: 'Mark every card bought before this order is ready to pay.' };
    }
    await prisma.order.update({
      where: { id: orderId },
      data: {
        ...(order.status === 'PENDING' ? { status: 'PROCESSING' as const } : {}),
        fulfillmentChannel: 'CARDMARKET',
        cardmarketQueuedAt: order.cardmarketQueuedAt ?? new Date(),
        cardmarketPreparedAt: order.cardmarketPreparedAt ?? new Date(),
        cardmarketStartedAt: null,
        cardmarketPaidAt: null,
        cardmarketLastError: null,
      },
    });
    return { ok: true, state: 'ready' };
  }

  const payable = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      cardmarketPreparedAt: true,
      cardmarketInvoiceFile: true,
      items: { select: { cardmarketBuyStatus: true } },
    },
  });
  const linesBought =
    !!payable?.items.length && payable.items.every((line) => line.cardmarketBuyStatus === 'bought');
  if (!payable?.cardmarketPreparedAt && !linesBought) {
    return { ok: false, status: 400, error: 'Mark every card bought before marking the order paid.' };
  }
  if (!payable?.cardmarketInvoiceFile) {
    return { ok: false, status: 400, error: 'Save the Cardmarket invoice on this order before marking it paid.' };
  }

  await prisma.order.update({
    where: { id: orderId },
    data: {
      cardmarketPaidAt: new Date(),
      cardmarketStartedAt: null,
      cardmarketLastError: null,
      cardmarketPreparedAt: payable.cardmarketPreparedAt ?? new Date(),
      ...(order.fulfillmentChannel == null ? { fulfillmentChannel: 'CARDMARKET' as const } : {}),
    },
  });
  return { ok: true, state: 'paid' };
}

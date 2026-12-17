import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { verifyFulfillmentScriptKey } from '@/lib/fulfillment-script-auth';
import {
  notifyAdminsCardmarketCartReady,
  notifyAdminsCardmarketCopiesNeedHuman,
  notifyAdminsCardmarketOrderFailed,
} from '@/lib/cardmarket-browser/notify-admin';
import { cartGate, isProductCopyLimit } from '@/lib/cardmarket-queue-state';

export const dynamic = 'force-dynamic';

function str(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

/** Keep only the known, bounded fields of what the worker reports (texts come from Cardmarket pages). */
function sanitizeResult(raw: unknown): Prisma.InputJsonObject {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const cart = (r.cart && typeof r.cart === 'object' ? r.cart : {}) as Record<string, unknown>;
  const lines = (Array.isArray(r.lines) ? r.lines : []).slice(0, 100).map((entry) => {
    const l = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    return {
      itemId: str(l.itemId, 60),
      cardName: str(l.cardName, 200),
      productUrl: str(l.productUrl, 500),
      matchedBy: str(l.matchedBy, 30),
      seller: str(l.seller, 120),
      itemLocation: str(l.itemLocation, 80),
      salesCount: typeof l.salesCount === 'number' ? l.salesCount : null,
      priceLabel: str(l.priceLabel, 40),
      condition: str(l.condition, 40),
      language: str(l.language, 40),
    };
  });
  return {
    cartUrl: str(r.cartUrl, 300),
    game: str(r.game, 40),
    shipTo: str(r.shipTo, 20),
    warnings: (Array.isArray(r.warnings) ? r.warnings : [])
      .slice(0, 50)
      .map((w) => str(w, 600))
      .filter((w): w is string => w !== null),
    lines,
    addressOnCart: r.addressOnCart === true,
    cart: {
      itemCount: typeof cart.itemCount === 'number' ? cart.itemCount : null,
      totalLabel: str(cart.totalLabel, 200),
    },
  };
}

/**
 * The worker reports how a claimed job ended (auth: x-fulfillment-key).
 * Body: { orderId, claimedAt, success: true, result } | { orderId, claimedAt, success: false, error, requeue? }.
 * `requeue` puts the order back in the queue untouched (browser logged out / security check) —
 * the order is not at fault, the worker just has to wait for a person.
 */
export async function POST(request: Request) {
  if (!verifyFulfillmentScriptKey(request)) {
    return NextResponse.json({ error: 'Invalid fulfillment key' }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const orderId = str(body.orderId, 60);
  if (body.needsHuman === true) {
    if (!orderId) return NextResponse.json({ error: 'orderId is required' }, { status: 400 });
    return tellHumanToAddTheRest(orderId, body);
  }

  if (body.topUp === true) {
    if (!orderId) return NextResponse.json({ error: 'orderId is required' }, { status: 400 });
    if (body.success !== true) return NextResponse.json({ applied: false });
    return applyCartTopUp(orderId, body.result);
  }

  const claimedAt = typeof body.claimedAt === 'string' ? new Date(body.claimedAt) : null;
  if (!orderId || !claimedAt || Number.isNaN(claimedAt.getTime())) {
    return NextResponse.json({ error: 'orderId and claimedAt are required' }, { status: 400 });
  }

  // Only the claim this worker holds may be finished: an order that was reset or re-queued in the
  // meantime has a different (or no) claim time and is left alone.
  const claim: Prisma.OrderWhereInput = {
    id: orderId,
    // A stored timestamp can differ by a millisecond from the ISO string the worker sends back.
    // An exact match then drops the report and the order stays "running", which blocks the queue.
    cardmarketStartedAt: {
      gte: new Date(claimedAt.getTime() - 2_000),
      lte: new Date(claimedAt.getTime() + 2_000),
    },
    cardmarketPreparedAt: null,
  };

  if (body.success === true) {
    const result = sanitizeResult(body.result);
    const reported = result as {
      cart?: { itemCount?: number | null };
      addressOnCart?: boolean;
      lines?: unknown[];
    };
    const itemCount = typeof reported.cart?.itemCount === 'number' ? reported.cart.itemCount : null;
    const ordered = await prisma.orderItem.count({ where: { orderId } });
    const gate = cartGate({
      itemCount,
      cardsAdded: Array.isArray(reported.lines) ? reported.lines.length : 0,
      addressOnCart: reported.addressOnCart === true,
      ordered,
    });
    if (gate === 'reject') {
      const error =
        itemCount === 0
          ? 'The Cardmarket cart was empty, so this order was not left holding the queue.'
          : 'The cart could not be confirmed, so this order was not left holding the queue.';
      const updated = await prisma.order.updateMany({
        where: claim,
        data: {
          cardmarketStartedAt: null,
          cardmarketLastError: error,
          cardmarketResult: result,
        },
      });
      if (updated.count !== 1) {
        return NextResponse.json({ applied: false });
      }
      notifyAdminsCardmarketOrderFailed({ orderId, error }).catch((err) =>
        console.error('Cardmarket notify email failed:', err)
      );
      return NextResponse.json({ applied: true, state: 'error' });
    }

    const updated = await prisma.order.updateMany({
      where: claim,
      data: {
        status: 'PROCESSING',
        fulfillmentChannel: 'CARDMARKET',
        cardmarketPreparedAt: new Date(),
        cardmarketLastError: null,
        cardmarketResult: result,
      },
    });
    if (updated.count !== 1) {
      return NextResponse.json({ applied: false });
    }

    const savedLines = result.lines as Array<{ itemId?: string | null; productUrl?: string | null }>;
    await Promise.all(
      savedLines
        .filter((line) => line.itemId && line.productUrl)
        .map((line) =>
          prisma.orderItem.updateMany({
            where: { id: line.itemId!, orderId },
            data: { cardmarketProductUrl: line.productUrl! },
          })
        )
    );

    const lines = (result.lines as Array<Record<string, string | number | null>>).map((l) =>
      [
        l.cardName,
        l.priceLabel,
        l.seller ? `seller ${l.seller}${l.salesCount != null ? ` (${l.salesCount} sales)` : ''}` : null,
        [l.condition, l.language].filter(Boolean).join(', ') || null,
        l.productUrl,
      ]
        .filter(Boolean)
        .join(' · ')
    );
    if (ordered > 0 && itemCount != null && itemCount >= ordered) {
      notifyAdminsCardmarketCartReady({
        pullforgeOrderIds: [orderId],
        lines,
        warnings: result.warnings as string[],
        cartUrl: (result.cartUrl as string | null) ?? undefined,
        readyToPay: gate === 'pay',
      }).catch((err) => console.error('Cardmarket notify email failed:', err));
    }

    return NextResponse.json({ applied: true, state: 'ready' });
  }

  if (body.requeue === true) {
    const updated = await prisma.order.updateMany({
      where: claim,
      data: { cardmarketStartedAt: null },
    });
    return NextResponse.json({ applied: updated.count === 1, state: 'queued' });
  }

  const error = str(body.error, 2000) ?? 'Cardmarket cart automation failed (no reason reported).';
  const updated = await prisma.order.updateMany({
    where: claim,
    data: { cardmarketStartedAt: null, cardmarketLastError: error },
  });
  if (updated.count !== 1) {
    return NextResponse.json({ applied: false });
  }
  notifyAdminsCardmarketOrderFailed({ orderId, error }).catch((err) =>
    console.error('Cardmarket notify email failed:', err)
  );
  return NextResponse.json({ applied: true, state: 'error' });
}

/**
 * Cardmarket stopped this account from adding more copies. Email once, and remember that
 * so a later restart does not email again or keep clicking add.
 */
async function tellHumanToAddTheRest(orderId: string, body: Record<string, unknown>) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, cardmarketPreparedAt: { not: null }, cardmarketPaidAt: null },
    select: { id: true, cardmarketLastError: true, _count: { select: { items: true } } },
  });
  if (!order) return NextResponse.json({ applied: false });

  const ordered = order._count.items;
  const inCart = typeof body.itemCount === 'number' ? body.itemCount : 0;
  const cardName = str(body.cardName, 200) ?? 'this card';
  const addressOnCart = body.addressOnCart === true;
  const alreadyTold = isProductCopyLimit(order.cardmarketLastError ?? '');
  const note = `Cardmarket will not take more copies of this card. You have exceeded the maximum amount of items you can add to your shopping cart for this product. ${inCart} of ${ordered} are in the cart. Add the rest by hand.`;

  if (!alreadyTold) {
    notifyAdminsCardmarketCopiesNeedHuman({
      orderId,
      inCart,
      ordered,
      cardName,
      addressOnCart,
      cartUrl: str(body.cartUrl, 300) ?? undefined,
    }).catch((err) => console.error('Cardmarket notify email failed:', err));
  }

  await prisma.order.update({
    where: { id: orderId },
    data: { cardmarketLastError: note },
  });
  return NextResponse.json({ applied: true, alreadyTold, inCart, ordered });
}

/**
 * The cart already holds this order and the worker added the copies that were missing.
 * Does not mark the order paid and does not release the hold.
 */
async function applyCartTopUp(orderId: string, raw: unknown) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, cardmarketPreparedAt: { not: null }, cardmarketPaidAt: null },
    select: { id: true, _count: { select: { items: true } } },
  });
  if (!order) return NextResponse.json({ applied: false });

  const ordered = order._count.items;
  const result = sanitizeResult(raw);
  const cart = result.cart as { itemCount?: number | null };
  const itemCount = typeof cart.itemCount === 'number' ? cart.itemCount : null;
  if (itemCount == null || itemCount < 1) return NextResponse.json({ applied: false });

  const lines = Array.isArray(result.lines) ? result.lines : [];
  const addressOnCart = result.addressOnCart === true;
  const gate = cartGate({
    itemCount,
    cardsAdded: lines.length,
    addressOnCart,
    ordered,
  });

  await prisma.order.update({
    where: { id: orderId },
    data: {
      cardmarketResult: result,
      cardmarketLastError:
        itemCount < ordered ? `Cart has ${itemCount} of ${ordered} cards. Still adding the rest.` : null,
    },
  });

  const savedLines = lines as Array<{ itemId?: string | null; productUrl?: string | null }>;
  await Promise.all(
    savedLines
      .filter((line) => line.itemId && line.productUrl)
      .map((line) =>
        prisma.orderItem.updateMany({
          where: { id: line.itemId!, orderId },
          data: { cardmarketProductUrl: line.productUrl! },
        })
      )
  );

  if (itemCount >= ordered) {
    const readable = (result.lines as Array<Record<string, string | number | null>>).map((l) =>
      [l.cardName, l.priceLabel, l.seller ? `seller ${l.seller}` : null, l.productUrl].filter(Boolean).join(' · ')
    );
    notifyAdminsCardmarketCartReady({
      pullforgeOrderIds: [orderId],
      lines: readable,
      warnings: result.warnings as string[],
      cartUrl: (result.cartUrl as string | null) ?? undefined,
      readyToPay: gate === 'pay',
    }).catch((err) => console.error('Cardmarket notify email failed:', err));
  }

  return NextResponse.json({ applied: true, state: gate, itemCount, ordered });
}

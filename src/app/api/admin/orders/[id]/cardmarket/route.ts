import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import {
  cardmarketCartUrlForItems,
  cardmarketQueueState,
  failStaleCardmarketClaims,
  findCardmarketCartBlocker,
} from '@/lib/cardmarket-queue';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Queue state of one order (the orders page polls this while the worker is busy). */
export async function GET(_request: Request, { params }: Params) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  await failStaleCardmarketClaims();
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }

  return NextResponse.json({
    state: cardmarketQueueState(order),
    status: order.status,
    fulfillmentChannel: order.fulfillmentChannel,
    cartUrl: cardmarketCartUrlForItems(order.items),
    error: order.cardmarketLastError,
    result: order.cardmarketResult,
    cardmarketQueuedAt: order.cardmarketQueuedAt?.toISOString() ?? null,
    cardmarketStartedAt: order.cardmarketStartedAt?.toISOString() ?? null,
    cardmarketPreparedAt: order.cardmarketPreparedAt?.toISOString() ?? null,
    cardmarketPaidAt: order.cardmarketPaidAt?.toISOString() ?? null,
  });
}

/**
 * Send the order to the Cardmarket queue (also "Retry" after an error and "Fill again" for a
 * filled cart). The worker picks it up; nothing is bought here.
 */
export async function POST(_request: Request, { params }: Params) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }
  if (order.assignedShopId) {
    return NextResponse.json(
      { error: 'Order is assigned to a shop. Unassign it before sending it to Cardmarket.' },
      { status: 400 }
    );
  }
  if (order.items.length === 0) {
    return NextResponse.json({ error: 'Order has no items' }, { status: 400 });
  }
  const sendable =
    order.status === 'PENDING' ||
    (order.status === 'PROCESSING' &&
      (order.fulfillmentChannel === 'CARDMARKET' || order.fulfillmentChannel === null));
  if (!sendable) {
    return NextResponse.json(
      { error: `Order is ${order.status.toLowerCase()} — only pending / processing orders can be sent to Cardmarket.` },
      { status: 400 }
    );
  }

  const state = cardmarketQueueState(order);
  if (state === 'queued' || state === 'running') {
    return NextResponse.json({ accepted: true, state }, { status: 202 });
  }
  if (state === 'paid') {
    return NextResponse.json(
      { error: 'This order is already marked as paid on Cardmarket. Reset it first if it really has to be bought again.' },
      { status: 400 }
    );
  }

  const blocker = await findCardmarketCartBlocker(id);
  await prisma.order.update({
    where: { id },
    data: {
      fulfillmentChannel: 'CARDMARKET',
      cardmarketQueuedAt: new Date(),
      cardmarketStartedAt: null,
      cardmarketPreparedAt: null,
      cardmarketPaidAt: null,
      cardmarketLastError: null,
      cardmarketResult: Prisma.DbNull,
    },
  });

  return NextResponse.json(
    {
      accepted: true,
      state: 'queued',
      blockedBy: blocker ? { orderId: blocker.id, shippingName: blocker.shippingName } : null,
    },
    { status: 202 }
  );
}

/** Take the order out of the Cardmarket flow again (back to an untouched pending order). */
export async function DELETE(_request: Request, { params }: Params) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  await failStaleCardmarketClaims();
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }

  const state = cardmarketQueueState(order);
  if (state === 'running') {
    return NextResponse.json(
      { error: 'The worker is filling the cart for this order right now. Wait until it has finished (a few minutes).' },
      { status: 409 }
    );
  }

  const wasCardmarketProcessing =
    order.status === 'PROCESSING' && order.fulfillmentChannel === 'CARDMARKET';
  await prisma.order.update({
    where: { id },
    data: {
      ...(wasCardmarketProcessing ? { status: 'PENDING' as const } : {}),
      ...(order.fulfillmentChannel === 'CARDMARKET' ? { fulfillmentChannel: null } : {}),
      cardmarketQueuedAt: null,
      cardmarketStartedAt: null,
      cardmarketPreparedAt: null,
      cardmarketPaidAt: null,
      cardmarketLastError: null,
      cardmarketResult: Prisma.DbNull,
    },
  });
  // The cart itself is not touched here: if it was filled for this order, the next order's run
  // empties it first.
  return NextResponse.json({ success: true, state: 'idle', hadFilledCart: state === 'ready' });
}

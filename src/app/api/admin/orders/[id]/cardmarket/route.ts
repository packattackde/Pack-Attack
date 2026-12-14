import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import {
  cardmarketCartUrlForItems,
  cardmarketQueueState,
  failStaleCardmarketClaims,
  findCardmarketCartBlocker,
  setCardmarketAdminState,
  type CardmarketAdminTarget,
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

const ADMIN_TARGETS = ['idle', 'queued', 'ready', 'paid'] as const;

/**
 * Move the order to a Cardmarket state. Body `{ to: "idle" | "queued" | "ready" | "paid" }`.
 * No body means queued. Allowed from every current state, including paid and while a fill is running.
 */
export async function POST(request: Request, { params }: Params) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  let to: CardmarketAdminTarget = 'queued';
  const raw = await request.text();
  if (raw.trim()) {
    try {
      const body = JSON.parse(raw) as { to?: string };
      if (body.to && !(ADMIN_TARGETS as readonly string[]).includes(body.to)) {
        return NextResponse.json({ error: 'Unknown state' }, { status: 400 });
      }
      if (body.to) to = body.to as CardmarketAdminTarget;
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }
  }

  const moved = await setCardmarketAdminState(id, to);
  if (!moved.ok) {
    return NextResponse.json({ error: moved.error }, { status: moved.status });
  }
  const blocker = to === 'queued' ? await findCardmarketCartBlocker(id) : null;
  return NextResponse.json(
    {
      accepted: true,
      state: moved.state,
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
  const moved = await setCardmarketAdminState(id, 'idle');
  if (!moved.ok) {
    return NextResponse.json({ error: moved.error }, { status: moved.status });
  }
  return NextResponse.json({ success: true, state: 'idle', hadFilledCart: state === 'ready' });
}

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import { allLinesBought, buyingDeskState } from '@/lib/cardmarket-buying-desk';

export const dynamic = 'force-dynamic';

/** Mark one buy-list line bought, missing, or open again. Body: { itemId, status: "bought" | "missing" | null }. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  let body: { itemId?: unknown; status?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  if (typeof body.itemId !== 'string' || !body.itemId) {
    return NextResponse.json({ error: 'itemId is required' }, { status: 400 });
  }
  const status = body.status === 'bought' || body.status === 'missing' || body.status === null ? body.status : undefined;
  if (status === undefined) {
    return NextResponse.json({ error: 'status must be bought, missing, or empty' }, { status: 400 });
  }

  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const state = buyingDeskState(order);
  if (state === 'idle' || state === 'paid') {
    return NextResponse.json({ error: 'This order is not open for buying.' }, { status: 400 });
  }
  if (order.cardmarketClaimedById !== admin.session.user.id) {
    return NextResponse.json({ error: 'Claim this order before marking cards.' }, { status: 409 });
  }

  const updatedLine = await prisma.orderItem.updateMany({
    where: { id: body.itemId, orderId: id },
    data: {
      cardmarketBuyStatus: status,
      cardmarketBoughtAt: status === 'bought' ? new Date() : null,
    },
  });
  if (updatedLine.count !== 1) {
    return NextResponse.json({ error: 'Order item not found' }, { status: 404 });
  }

  const items = await prisma.orderItem.findMany({
    where: { orderId: id },
    select: { id: true, cardmarketBuyStatus: true, cardmarketBoughtAt: true },
  });
  const bought = allLinesBought(items);
  const orderUpdate = await prisma.order.update({
    where: { id },
    data: {
      cardmarketPreparedAt: bought ? (order.cardmarketPreparedAt ?? new Date()) : null,
      cardmarketLastError: null,
    },
  });

  return NextResponse.json({
    success: true,
    items: items.map((item) => ({
      id: item.id,
      cardmarketBuyStatus: item.cardmarketBuyStatus,
      cardmarketBoughtAt: item.cardmarketBoughtAt?.toISOString() ?? null,
    })),
    cardmarketPreparedAt: orderUpdate.cardmarketPreparedAt?.toISOString() ?? null,
  });
}

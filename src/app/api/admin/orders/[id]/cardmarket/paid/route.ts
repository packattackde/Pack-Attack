import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import { cardmarketQueueState } from '@/lib/cardmarket-queue';

export const dynamic = 'force-dynamic';

/**
 * Admin confirms that the filled cart was paid on Cardmarket. This only records the fact — it
 * frees the cart so the worker may start the next queued order.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }

  const state = cardmarketQueueState(order);
  if (state === 'paid') {
    return NextResponse.json({
      success: true,
      state,
      cardmarketPaidAt: order.cardmarketPaidAt?.toISOString() ?? null,
    });
  }
  if (state !== 'ready') {
    return NextResponse.json(
      { error: 'Only an order with a filled Cardmarket cart can be marked as paid.' },
      { status: 400 }
    );
  }

  const paidAt = new Date();
  // Paid on Pullforge means this order is done. It must not keep holding the cart stack.
  await prisma.order.update({
    where: { id },
    data: { cardmarketPaidAt: paidAt, cardmarketStartedAt: null },
  });
  return NextResponse.json({ success: true, state: 'paid', cardmarketPaidAt: paidAt.toISOString() });
}

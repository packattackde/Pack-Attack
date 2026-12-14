import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import { setCardmarketAdminState } from '@/lib/cardmarket-queue';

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

  if (order.cardmarketPaidAt) {
    return NextResponse.json({
      success: true,
      state: 'paid',
      cardmarketPaidAt: order.cardmarketPaidAt.toISOString(),
    });
  }

  const moved = await setCardmarketAdminState(id, 'paid');
  if (!moved.ok) {
    return NextResponse.json({ error: moved.error }, { status: moved.status });
  }
  const paid = await prisma.order.findUnique({
    where: { id },
    select: { cardmarketPaidAt: true },
  });
  return NextResponse.json({
    success: true,
    state: 'paid',
    cardmarketPaidAt: paid?.cardmarketPaidAt?.toISOString() ?? null,
  });
}

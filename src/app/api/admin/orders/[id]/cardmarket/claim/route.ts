import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import { buyerLabel, buyingDeskState } from '@/lib/cardmarket-buying-desk';

export const dynamic = 'force-dynamic';

/** Claim, release, or take over a Cardmarket buy. Body: { action: "claim" | "release" | "takeover" }. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  let action = '';
  try {
    const body = (await request.json()) as { action?: unknown };
    action = typeof body.action === 'string' ? body.action : '';
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  if (action !== 'claim' && action !== 'release' && action !== 'takeover') {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  }

  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const state = buyingDeskState(order);
  if (state === 'idle') {
    return NextResponse.json({ error: 'Prepare the buy list first.' }, { status: 400 });
  }
  if (state === 'paid') {
    return NextResponse.json({ error: 'This order is already paid.' }, { status: 400 });
  }

  const adminId = admin.session.user.id;
  const adminName = buyerLabel(admin.session.user.name, admin.session.user.email);

  if (action === 'claim') {
    if (order.cardmarketClaimedById && order.cardmarketClaimedById !== adminId) {
      return NextResponse.json(
        { error: `${order.cardmarketClaimedByName || 'Another admin'} is already buying this order.` },
        { status: 409 }
      );
    }
    const updated = await prisma.order.update({
      where: { id },
      data: {
        cardmarketClaimedById: adminId,
        cardmarketClaimedByName: adminName,
        cardmarketClaimedAt: order.cardmarketClaimedAt ?? new Date(),
      },
    });
    return NextResponse.json({
      success: true,
      cardmarketClaimedById: updated.cardmarketClaimedById,
      cardmarketClaimedByName: updated.cardmarketClaimedByName,
      cardmarketClaimedAt: updated.cardmarketClaimedAt?.toISOString() ?? null,
    });
  }

  if (action === 'release') {
    if (order.cardmarketClaimedById && order.cardmarketClaimedById !== adminId) {
      return NextResponse.json(
        { error: 'Only the person buying this order can release it. Use Take over to continue it.' },
        { status: 409 }
      );
    }
    await prisma.order.update({
      where: { id },
      data: {
        cardmarketClaimedById: null,
        cardmarketClaimedByName: null,
        cardmarketClaimedAt: null,
      },
    });
    return NextResponse.json({
      success: true,
      cardmarketClaimedById: null,
      cardmarketClaimedByName: null,
      cardmarketClaimedAt: null,
    });
  }

  const updated = await prisma.order.update({
    where: { id },
    data: {
      cardmarketClaimedById: adminId,
      cardmarketClaimedByName: adminName,
      cardmarketClaimedAt: new Date(),
    },
  });
  return NextResponse.json({
    success: true,
    cardmarketClaimedById: updated.cardmarketClaimedById,
    cardmarketClaimedByName: updated.cardmarketClaimedByName,
    cardmarketClaimedAt: updated.cardmarketClaimedAt?.toISOString() ?? null,
  });
}

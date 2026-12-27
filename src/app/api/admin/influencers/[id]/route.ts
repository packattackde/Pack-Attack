import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  let body: { active?: unknown; payoutRate?: unknown; bonusCoins?: unknown; notes?: unknown; name?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const data: {
    active?: boolean;
    payoutRate?: number;
    bonusCoins?: number;
    notes?: string | null;
    name?: string;
  } = {};

  if (typeof body.active === 'boolean') data.active = body.active;
  if (typeof body.name === 'string' && body.name.trim()) data.name = body.name.trim();
  if (body.payoutRate !== undefined) {
    const payoutRate = Number(body.payoutRate);
    if (!Number.isFinite(payoutRate) || payoutRate < 0 || payoutRate > 100) {
      return NextResponse.json({ error: 'Payout rate must be between 0 and 100' }, { status: 400 });
    }
    data.payoutRate = payoutRate;
  }
  if (body.bonusCoins !== undefined) {
    const bonusCoins = Number(body.bonusCoins);
    if (!Number.isFinite(bonusCoins) || bonusCoins < 0) {
      return NextResponse.json({ error: 'Bonus coins cannot be negative' }, { status: 400 });
    }
    data.bonusCoins = bonusCoins;
  }
  if (typeof body.notes === 'string') data.notes = body.notes.trim() || null;

  const influencer = await prisma.influencer.update({ where: { id }, data }).catch(() => null);
  if (!influencer) return NextResponse.json({ error: 'Influencer not found' }, { status: 404 });
  return NextResponse.json({ influencer });
}

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import { isValidInfluencerCode, normalizeInfluencerCode } from '@/lib/influencer-codes';
import { loadInfluencerStats } from '@/lib/influencer-stats';

export const dynamic = 'force-dynamic';

export async function GET() {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;
  return NextResponse.json({ influencers: await loadInfluencerStats() });
}

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  let body: { name?: unknown; code?: unknown; payoutRate?: unknown; bonusCoins?: unknown; notes?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const code = typeof body.code === 'string' ? normalizeInfluencerCode(body.code) : '';
  const payoutRate = Number(body.payoutRate);
  const bonusCoins = body.bonusCoins === undefined || body.bonusCoins === '' ? 0 : Number(body.bonusCoins);
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

  if (!name) return NextResponse.json({ error: 'Name is required' }, { status: 400 });
  if (!isValidInfluencerCode(code)) {
    return NextResponse.json({ error: 'Code must be 3 to 24 letters or numbers' }, { status: 400 });
  }
  if (!Number.isFinite(payoutRate) || payoutRate < 0 || payoutRate > 100) {
    return NextResponse.json({ error: 'Payout rate must be between 0 and 100' }, { status: 400 });
  }
  if (!Number.isFinite(bonusCoins) || bonusCoins < 0) {
    return NextResponse.json({ error: 'Bonus coins cannot be negative' }, { status: 400 });
  }

  try {
    const influencer = await prisma.influencer.create({
      data: {
        name,
        code,
        payoutRate,
        bonusCoins,
        notes: notes || null,
      },
    });
    return NextResponse.json({ influencer });
  } catch {
    return NextResponse.json({ error: 'That code already exists' }, { status: 409 });
  }
}

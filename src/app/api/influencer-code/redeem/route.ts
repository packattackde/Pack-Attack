import { NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isValidInfluencerCode, normalizeInfluencerCode } from '@/lib/influencer-codes';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let raw = '';
  try {
    const body = (await request.json()) as { code?: unknown };
    raw = typeof body.code === 'string' ? body.code : '';
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const code = normalizeInfluencerCode(raw);
  if (!isValidInfluencerCode(code)) {
    return NextResponse.json({ error: 'Enter a valid code' }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, influencerRedemption: { select: { id: true } } },
  });
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  if (user.influencerRedemption) {
    return NextResponse.json({ error: 'This account already redeemed a code' }, { status: 409 });
  }

  const influencer = await prisma.influencer.findUnique({ where: { code } });
  if (!influencer || !influencer.active) {
    return NextResponse.json({ error: 'This code is not valid' }, { status: 404 });
  }

  const bonusCoins = Number(influencer.bonusCoins);
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.influencerRedemption.create({
        data: {
          influencerId: influencer.id,
          userId: user.id,
          bonusCoins,
        },
      });
      if (bonusCoins > 0) {
        await tx.user.update({
          where: { id: user.id },
          data: { coins: { increment: bonusCoins } },
        });
      }
      const updated = await tx.user.findUnique({ where: { id: user.id }, select: { coins: true } });
      return { coins: Number(updated?.coins ?? 0) };
    });

    return NextResponse.json({
      success: true,
      code: influencer.code,
      name: influencer.name,
      bonusCoins,
      coins: result.coins,
    });
  } catch {
    return NextResponse.json({ error: 'This account already redeemed a code' }, { status: 409 });
  }
}

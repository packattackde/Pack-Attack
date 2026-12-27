import { NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getCurrentSession();
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: {
      influencerRedemption: {
        select: {
          redeemedAt: true,
          bonusCoins: true,
          influencer: { select: { code: true, name: true } },
        },
      },
    },
  });
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

  const redemption = user.influencerRedemption;
  return NextResponse.json({
    redeemed: redemption
      ? {
          code: redemption.influencer.code,
          name: redemption.influencer.name,
          bonusCoins: Number(redemption.bonusCoins),
          redeemedAt: redemption.redeemedAt.toISOString(),
        }
      : null,
  });
}

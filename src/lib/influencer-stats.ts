import { prisma } from '@/lib/prisma';
import { netUmsatz, payoutAmount } from '@/lib/influencer-codes';

export type InfluencerStats = {
  id: string;
  name: string;
  code: string;
  payoutRate: number;
  bonusCoins: number;
  active: boolean;
  notes: string | null;
  redemptions: number;
  umsatz: number;
  payout: number;
  users: Array<{
    userId: string;
    email: string;
    name: string | null;
    redeemedAt: string;
    umsatz: number;
  }>;
};

/** Coin-purchase Umsatz for one user after they redeemed, minus refunds. */
async function userUmsatz(userId: string, redeemedAt: Date): Promise<number> {
  const invoices = await prisma.invoice.findMany({
    where: {
      userId,
      type: 'COIN_PURCHASE',
      issuedAt: { gte: redeemedAt },
    },
    select: { grossAmount: true, refundedAmount: true },
  });
  return invoices.reduce(
    (sum, invoice) => sum + netUmsatz(Number(invoice.grossAmount), Number(invoice.refundedAmount)),
    0
  );
}

export async function loadInfluencerStats(): Promise<InfluencerStats[]> {
  const influencers = await prisma.influencer.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      redemptions: {
        orderBy: { redeemedAt: 'desc' },
        include: { user: { select: { id: true, email: true, name: true } } },
      },
    },
  });

  const rows: InfluencerStats[] = [];
  for (const influencer of influencers) {
    const users = [];
    let umsatz = 0;
    for (const redemption of influencer.redemptions) {
      const spent = await userUmsatz(redemption.userId, redemption.redeemedAt);
      umsatz += spent;
      users.push({
        userId: redemption.user.id,
        email: redemption.user.email,
        name: redemption.user.name,
        redeemedAt: redemption.redeemedAt.toISOString(),
        umsatz: spent,
      });
    }
    const rate = Number(influencer.payoutRate);
    rows.push({
      id: influencer.id,
      name: influencer.name,
      code: influencer.code,
      payoutRate: rate,
      bonusCoins: Number(influencer.bonusCoins),
      active: influencer.active,
      notes: influencer.notes,
      redemptions: influencer.redemptions.length,
      umsatz: Math.round(umsatz * 100) / 100,
      payout: payoutAmount(umsatz, rate),
      users,
    });
  }
  return rows;
}

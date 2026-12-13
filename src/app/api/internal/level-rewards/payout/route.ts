import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isValidCronBearer } from '@/lib/cron-auth';

/**
 * POST /api/internal/level-rewards/payout
 * Protected by CRON_SECRET. Pays out pending level-up coins to all users
 * who have deferred rewards from the previous month.
 */
export async function POST(request: Request) {
  try {
    if (!isValidCronBearer(request)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const now = new Date();

    // Fetch all users with pending coins
    const users = await prisma.user.findMany({
      where: { levelCoinsPending: { gt: 0 } },
      select: { id: true, levelCoinsPending: true },
      orderBy: { id: 'asc' },
    });

    let totalPaid = 0;
    let usersPaid = 0;

    for (const user of users) {
      const paid = await prisma.user.updateMany({
        where: { id: user.id, levelCoinsPending: user.levelCoinsPending },
        data: {
          coins: { increment: user.levelCoinsPending },
          levelCoinsPending: 0,
          levelCoinsEarnedThisMonth: 0,
          levelCoinsMonthStart: now,
        },
      });
      if (paid.count === 1) {
        totalPaid += Number(user.levelCoinsPending);
        usersPaid += 1;
      }
    }

    console.log(`[LEVEL-REWARDS] Paid out ${totalPaid} coins to ${usersPaid} users`);

    return NextResponse.json({
      success: true,
      usersProcessed: usersPaid,
      totalCoinsPaid: totalPaid,
    });
  } catch (error) {
    console.error('[LEVEL-REWARDS] Payout error:', error);
    return NextResponse.json({ error: 'Failed to process payout' }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { achievementsCache, cacheKeys } from '@/lib/cache';

// POST: Claim reward for an unlocked achievement
export async function POST(request: NextRequest) {
  try {
    // Rate limit: 30 claims per minute (general rate)
    const rateLimitResult = await rateLimit(request, 'general');
    if (!rateLimitResult.success && rateLimitResult.response) {
      return rateLimitResult.response;
    }

    const session = await getCurrentSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const { achievementId } = await request.json();

    if (!achievementId) {
      return NextResponse.json({ error: 'Achievement ID required' }, { status: 400 });
    }

    // Get the user achievement
    const userAchievement = await prisma.userAchievement.findUnique({
      where: {
        userId_achievementId: {
          userId: user.id,
          achievementId,
        },
      },
      include: { achievement: true },
    });

    if (!userAchievement) {
      return NextResponse.json({ error: 'Achievement not found' }, { status: 404 });
    }

    if (!userAchievement.unlockedAt) {
      return NextResponse.json({ error: 'Achievement not yet unlocked' }, { status: 400 });
    }

    if (userAchievement.rewardClaimed) {
      return NextResponse.json({ error: 'Reward already claimed' }, { status: 400 });
    }

    const coinReward = Number(userAchievement.achievement.coinReward);

    // Validate coin reward is a positive number
    if (isNaN(coinReward) || coinReward <= 0) {
      console.error('Invalid coin reward:', userAchievement.achievement.coinReward);
      return NextResponse.json({ error: 'Invalid achievement reward' }, { status: 500 });
    }

    const [updatedUser, updatedAchievement] = await prisma.$transaction(async (tx) => {
      const claimed = await tx.userAchievement.updateMany({
        where: {
          id: userAchievement.id,
          userId: user.id,
          rewardClaimed: false,
          unlockedAt: { not: null },
        },
        data: { rewardClaimed: true },
      });
      if (claimed.count !== 1) {
        throw new Error('ALREADY_CLAIMED');
      }
      const updatedUserRow = await tx.user.update({
        where: { id: user.id },
        data: { coins: { increment: coinReward } },
      });
      const updatedAchievementRow = await tx.userAchievement.findUniqueOrThrow({
        where: { id: userAchievement.id },
      });
      return [updatedUserRow, updatedAchievementRow] as const;
    });

    // Verify the transaction succeeded
    if (!updatedUser || !updatedAchievement.rewardClaimed) {
      console.error('Transaction failed to update user or achievement');
      return NextResponse.json({ error: 'Failed to process claim' }, { status: 500 });
    }

    achievementsCache.delete(cacheKeys.userAchievements(user.id));

    return NextResponse.json({
      success: true,
      coinsAwarded: coinReward,
      newBalance: Number(updatedUser.coins),
      achievementName: userAchievement.achievement.name,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ALREADY_CLAIMED') {
      return NextResponse.json({ error: 'Reward already claimed' }, { status: 400 });
    }
    console.error('Error claiming achievement reward:', error);
    return NextResponse.json({ error: 'Failed to claim reward' }, { status: 500 });
  }
}

// PUT: Claim all unclaimed rewards at once
export async function PUT(request: NextRequest) {
  try {
    // Rate limit: 30 claims per minute (general rate)
    const rateLimitResult = await rateLimit(request, 'general');
    if (!rateLimitResult.success && rateLimitResult.response) {
      return rateLimitResult.response;
    }

    const session = await getCurrentSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Get all unlocked but unclaimed achievements
    const unclaimedAchievements = await prisma.userAchievement.findMany({
      where: {
        userId: user.id,
        unlockedAt: { not: null },
        rewardClaimed: false,
      },
      include: { achievement: true },
    });

    if (unclaimedAchievements.length === 0) {
      return NextResponse.json({ 
        success: true, 
        message: 'No rewards to claim',
        coinsAwarded: 0,
        newBalance: Number(user.coins),
      });
    }

    // Calculate total coins to award
    const totalCoins = unclaimedAchievements.reduce(
      (sum, ua) => sum + Number(ua.achievement.coinReward), 
      0
    );

    // Validate total coins
    if (isNaN(totalCoins) || totalCoins <= 0) {
      console.error('Invalid total coins:', totalCoins);
      return NextResponse.json({ error: 'Invalid achievement rewards' }, { status: 500 });
    }

    // Update user coins and mark all rewards as claimed
    const { updatedUser, awarded } = await prisma.$transaction(async (tx) => {
      let awardedCoins = 0;
      for (const ua of unclaimedAchievements) {
        const claimed = await tx.userAchievement.updateMany({
          where: { id: ua.id, userId: user.id, rewardClaimed: false },
          data: { rewardClaimed: true },
        });
        if (claimed.count === 1) {
          awardedCoins += Number(ua.achievement.coinReward);
        }
      }
      if (awardedCoins <= 0) {
        throw new Error('ALREADY_CLAIMED');
      }
      const updatedUserRow = await tx.user.update({
        where: { id: user.id },
        data: { coins: { increment: awardedCoins } },
      });
      return { updatedUser: updatedUserRow, awarded: awardedCoins };
    });

    // Verify the transaction succeeded
    if (!updatedUser) {
      console.error('Transaction failed to update user');
      return NextResponse.json({ error: 'Failed to process claims' }, { status: 500 });
    }

    achievementsCache.delete(cacheKeys.userAchievements(user.id));

    return NextResponse.json({
      success: true,
      achievementsClaimed: unclaimedAchievements.length,
      coinsAwarded: awarded,
      newBalance: Number(updatedUser.coins),
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ALREADY_CLAIMED') {
      return NextResponse.json({ error: 'Reward already claimed' }, { status: 409 });
    }
    console.error('Error claiming all rewards:', error);
    return NextResponse.json({ error: 'Failed to claim rewards' }, { status: 500 });
  }
}

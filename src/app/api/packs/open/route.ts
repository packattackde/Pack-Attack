import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { prisma, withRetry } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { awardXp } from '@/lib/level';
import { cardFromSeed, weightsFromCards } from '@/lib/fair-draw';

const openPackSchema = z.object({
  boxId: z.string(),
  quantity: z.number().int().min(1).max(4),
  openId: z.string().min(1),
  /** § 356 Abs. 5 BGB — express consent to immediate digital performance */
  digitalWithdrawalConsent: z.literal(true),
});

export async function POST(request: NextRequest) {
  try {
    // Apply rate limiting - 10 pack opens per minute
    const rateLimitResult = await rateLimit(request, 'boxOpening');
    if (!rateLimitResult.success && rateLimitResult.response) {
      return rateLimitResult.response;
    }

    const session = await getCurrentSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await withRetry(
      () => prisma.user.findUnique({
        where: { email: session.user.email },
      }),
      'pack-open:findUser'
    );

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const body = await request.json();
    const { boxId, quantity, openId } = openPackSchema.parse(body);
    // Consent flag validated by schema; pulls timestamped below serve as audit trail.

    const box = await withRetry(
      () => prisma.box.findUnique({
        where: { id: boxId },
        include: {
          cards: true,
        },
      }),
      'pack-open:findBox'
    );

    if (!box || !box.isActive) {
      return NextResponse.json({ error: 'Box not found' }, { status: 404 });
    }

    if (box.cards.length === 0) {
      return NextResponse.json({ error: 'Box has no cards' }, { status: 400 });
    }

    const boxPrice = Number(box.price);
    if (!Number.isFinite(boxPrice) || boxPrice <= 0 || box.cardsPerPack < 1 || box.cardsPerPack > 50) {
      return NextResponse.json({ error: 'Box not found' }, { status: 404 });
    }
    if (box.cards.some((card) => Number(card.coinValue) < 0 || Number(card.coinValue) > 100000)) {
      return NextResponse.json({ error: 'Box not found' }, { status: 404 });
    }
    const userCoins = Number(user.coins);
    const totalCost = boxPrice * quantity;
    if (userCoins < totalCost) {
      return NextResponse.json(
        { error: `Insufficient coins. Need ${totalCost.toFixed(2)}, have ${userCoins.toFixed(2)}` },
        { status: 400 }
      );
    }

    const locked = await prisma.packOpen.findFirst({
      where: {
        id: openId,
        userId: user.id,
        boxId: box.id,
        usedAt: null,
        createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
      },
    });
    if (!locked) {
      return NextResponse.json(
        { error: 'The draw lock expired. Open the pack again.' },
        { status: 409 }
      );
    }

    const weights = weightsFromCards(
      box.cards.map((card) => ({ id: card.id, pullRate: Number(card.pullRate) }))
    );
    const drawn: Array<{ index: number; cardId: string; roll: number }> = [];
    const pullsData: Array<{
      userId: string;
      boxId: string;
      cardId: string;
      cardValue: typeof box.cards[0]['coinValue'];
      packOpenId: string;
      fairIndex: number;
    }> = [];

    const cardCount = quantity * box.cardsPerPack;
    for (let index = 0; index < cardCount; index++) {
      const picked = cardFromSeed(weights, locked.seed, box.id, index);
      const card = box.cards.find((row) => row.id === picked.cardId);
      if (!card) throw new Error('Total pull rate is zero');
      drawn.push({ index, cardId: card.id, roll: picked.roll });
      pullsData.push({
        userId: user.id,
        boxId: box.id,
        cardId: card.id,
        cardValue: card.coinValue,
        packOpenId: locked.id,
        fairIndex: index,
      });
    }

    // One conditional update locks the user row. A second open cannot pass
    // the same balance check, and the response is only the rows this open created.
    const pulls = await prisma.$transaction(async (tx) => {
      const claimed = await tx.packOpen.updateMany({
        where: { id: locked.id, userId: user.id, usedAt: null },
        data: { usedAt: new Date(), weights: weights as unknown as Prisma.InputJsonValue },
      });
      if (claimed.count !== 1) throw new Error('SEED_USED');

      const deducted = await tx.user.updateMany({
        where: { id: user.id, coins: { gte: totalCost } },
        data: { coins: { decrement: totalCost } },
      });
      if (deducted.count !== 1) {
        throw new Error('INSUFFICIENT_COINS');
      }

      const createdRows = await tx.pull.createManyAndReturn({
        data: pullsData,
      });
      const createdPulls = await tx.pull.findMany({
        where: { id: { in: createdRows.map((row) => row.id) } },
        include: { card: true },
      });
      const byId = new Map(createdPulls.map((pull) => [pull.id, pull]));

      const opened = await tx.box.updateMany({
        where: { id: box.id, isActive: true },
        data: { popularity: { increment: quantity } },
      });
      if (opened.count !== 1) {
        throw new Error('BOX_UNAVAILABLE');
      }

      return createdRows.map((row) => byId.get(row.id)).filter((pull) => pull != null);
    });

    // Convert Decimal values to numbers for client
    const pullsForClient = pulls.map(pull => ({
      ...pull,
      cardValue: pull.cardValue ? Number(pull.cardValue) : null,
      card: pull.card ? {
        ...pull.card,
        coinValue: Number(pull.card.coinValue),
        pullRate: Number(pull.card.pullRate),
      } : null,
    }));

    const xpAmount = Math.round(10 * Number(box.price) * quantity);
    const levelResult = await awardXp(user.id, xpAmount, prisma);

    const balanceAfter = await prisma.user.findUnique({
      where: { id: user.id },
      select: { coins: true },
    });

    return NextResponse.json({
      success: true,
      pulls: pullsForClient,
      totalCost,
      remainingCoins: Number(balanceAfter?.coins ?? 0),
      levelResult,
      fairness: {
        seed: locked.seed,
        seedHash: locked.seedHash,
        boxId: box.id,
        weights,
        cards: drawn,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input', details: error.issues }, { status: 400 });
    }
    if (error instanceof Error && error.message === 'INSUFFICIENT_COINS') {
      return NextResponse.json({ error: 'Insufficient coins' }, { status: 400 });
    }
    if (error instanceof Error && error.message === 'BOX_UNAVAILABLE') {
      return NextResponse.json({ error: 'Box not found' }, { status: 404 });
    }
    if (error instanceof Error && error.message === 'SEED_USED') {
      return NextResponse.json({ error: 'The draw lock expired. Open the pack again.' }, { status: 409 });
    }
    console.error('Error opening pack:', error);
    return NextResponse.json({ error: 'Failed to open pack' }, { status: 500 });
  }
}


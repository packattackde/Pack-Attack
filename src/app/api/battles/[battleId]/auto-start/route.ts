import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { awardXp } from '@/lib/level';
import { isValidCronBearerFromHeader } from '@/lib/cron-auth';

type DrawCard = { id: string; name: string; coinValue: number; pullRate: number; imageUrlGatherer: string | null; imageUrlScryfall: string | null; rarity: string | null; boxId: string };

function drawRandomCard(cards: DrawCard[]) {
  const totalWeight = cards.reduce((sum, c) => sum + c.pullRate, 0);
  let roll = Math.random() * totalWeight;
  for (const card of cards) {
    roll -= card.pullRate;
    if (roll <= 0) return card;
  }
  return cards[cards.length - 1];
}

async function startBattleLogic(battleId: string) {
  const battle = await prisma.battle.findUnique({
    where: { id: battleId },
    include: {
      participants: {
        include: { user: { select: { id: true, name: true, isBot: true } } },
      },
      box: { include: { cards: true } },
      roundBoxes: {
        include: { box: { include: { cards: true } } },
        orderBy: { roundNumber: 'asc' },
      },
    },
  });

  if (!battle) throw new Error('Battle nicht gefunden');
  if (battle.status !== 'FULL' && battle.status !== 'READY') {
    throw new Error('Battle kann nicht gestartet werden');
  }

  // Auto-ready all bots
  await prisma.battleParticipant.updateMany({
    where: {
      battleId,
      user: { isBot: true },
      isReady: false,
    },
    data: { isReady: true },
  });

  // Mark all participants ready for auto-start
  await prisma.battleParticipant.updateMany({
    where: { battleId, isReady: false },
    data: { isReady: true },
  });

  const toDrawCards = (boxId: string, cards: Array<{ id: string; name: string; coinValue: unknown; pullRate: unknown; imageUrlGatherer: string | null; imageUrlScryfall: string | null; rarity: string | null }>): DrawCard[] =>
    cards.map(c => ({
      id: c.id,
      name: c.name,
      coinValue: Number(c.coinValue),
      pullRate: Number(c.pullRate),
      imageUrlGatherer: c.imageUrlGatherer,
      imageUrlScryfall: c.imageUrlScryfall,
      rarity: c.rarity,
      boxId,
    }));

  const roundCardMap = new Map<number, DrawCard[]>();
  if (battle.roundBoxes.length > 0) {
    for (const rb of battle.roundBoxes) {
      const cards = toDrawCards(rb.boxId, rb.box.cards);
      if (cards.length === 0) throw new Error(`Box "${rb.box.name}" (Runde ${rb.roundNumber}) hat keine Karten`);
      roundCardMap.set(rb.roundNumber, cards);
    }
  } else if (battle.box && battle.boxId) {
    const cards = toDrawCards(battle.boxId, battle.box.cards);
    if (cards.length === 0) throw new Error('Box hat keine Karten');
    for (let r = 1; r <= battle.rounds; r++) roundCardMap.set(r, cards);
  } else {
    throw new Error('Keine Boxen für dieses Battle konfiguriert');
  }

  const participantTotals: Record<string, number> = {};
  for (const p of battle.participants) {
    participantTotals[p.id] = 0;
  }

  const pullOps: Array<{ pullData: any; participantId: string; round: number; card: any; coinValue: number }> = [];

  for (let round = 1; round <= battle.rounds; round++) {
    const roundCards = roundCardMap.get(round);
    if (!roundCards || roundCards.length === 0) {
      throw new Error(`Runde ${round} hat keine Karten`);
    }
    for (const participant of battle.participants) {
      const card = drawRandomCard(roundCards);
      participantTotals[participant.id] += card.coinValue;
      pullOps.push({
        pullData: { boxId: card.boxId, userId: participant.userId, cardId: card.id, cardValue: card.coinValue },
        participantId: participant.id,
        round,
        card,
        coinValue: card.coinValue,
      });
    }
  }

  const claimed = await prisma.battle.updateMany({
    where: { id: battleId, status: { in: ['FULL', 'READY'] } },
    data: { status: 'ACTIVE', startedAt: new Date() },
  });
  if (claimed.count !== 1) {
    throw new Error('ALREADY_STARTED');
  }

  const createdPulls = await prisma.$transaction(async (tx) => {
    const results: Array<{ pullId: string; participantId: string; round: number; coinValue: number }> = [];
    for (const op of pullOps) {
      const pull = await tx.pull.create({ data: op.pullData });
      await tx.battlePull.create({
        data: {
          battleId,
          participantId: op.participantId,
          pullId: pull.id,
          roundNumber: op.round,
          coinValue: op.coinValue,
          itemName: op.card.name,
          itemImage: op.card.imageUrlGatherer || op.card.imageUrlScryfall,
          itemRarity: op.card.rarity,
        },
      });
      results.push({ pullId: pull.id, participantId: op.participantId, round: op.round, coinValue: op.coinValue });
    }
    for (const p of battle.participants) {
      await tx.battleParticipant.update({
        where: { id: p.id },
        data: { totalValue: Math.round(participantTotals[p.id]), roundsPulled: battle.rounds },
      });
    }
    return results;
  });

  if (battle.winCondition === 'SHARE_MODE') {
    const allPulls = [...createdPulls].sort((a, b) => a.coinValue - b.coinValue);
    const participantIds = battle.participants.map((p) => p.userId);
    for (let i = 0; i < allPulls.length; i++) {
      const targetUserId = participantIds[i % participantIds.length];
      await prisma.pull.update({ where: { id: allPulls[i].pullId }, data: { userId: targetUserId } });
      await prisma.battlePull.updateMany({ where: { pullId: allPulls[i].pullId }, data: { transferredToUserId: targetUserId } });
    }
    await prisma.battle.update({
      where: { id: battleId },
      data: { status: 'FINISHED_DRAW', finishedAt: new Date() },
    });
    for (const participant of battle.participants) {
      try { await awardXp(participant.userId, 20, prisma as any); } catch {}
    }
    return { battleId, isDraw: true, winnerId: null };
  }

  const useLowest = battle.winCondition === 'LOWEST';
  const sorted = battle.participants
    .map(p => ({ ...p, total: participantTotals[p.id] }))
    .sort((a, b) => useLowest ? a.total - b.total : b.total - a.total);

  const bestTotal = sorted[0].total;
  const winners = sorted.filter(p => p.total === bestTotal);
  const isDraw = winners.length > 1;

  let winnerId: string | null = null;

  if (isDraw) {
    await prisma.battle.update({
      where: { id: battleId },
      data: { status: 'FINISHED_DRAW', finishedAt: new Date() },
    });
  } else {
    winnerId = sorted[0].userId;
    const losers = sorted.filter(p => p.userId !== winnerId);

    const transferOps: string[] = [];
    for (const loser of losers) {
      const loserPulls = createdPulls
        .filter(p => p.participantId === loser.id)
        .sort((a, b) => a.coinValue !== b.coinValue ? a.coinValue - b.coinValue : a.round - b.round);

      if (battle.battleMode === 'LOWEST_CARD' && loserPulls.length > 0) {
        transferOps.push(loserPulls[0].pullId);
      } else if (battle.battleMode === 'HIGHEST_CARD' && loserPulls.length > 0) {
        transferOps.push(loserPulls[loserPulls.length - 1].pullId);
      }
    }

    if (transferOps.length > 0) {
      await prisma.$transaction(async (tx) => {
        for (const pullId of transferOps) {
          await tx.pull.update({ where: { id: pullId }, data: { userId: winnerId! } });
          await tx.battlePull.updateMany({ where: { pullId }, data: { transferredToUserId: winnerId } });
        }
      });
    }

    await prisma.battle.update({
      where: { id: battleId },
      data: { status: 'FINISHED_WIN', winnerId, finishedAt: new Date() },
    });
  }

  for (const p of battle.participants) {
    try {
      await awardXp(p.userId, p.userId === winnerId ? 50 : 20, prisma as any);
    } catch {}
  }

  return { battleId, isDraw, winnerId };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ battleId: string }> }
) {
  try {
    const { battleId } = await params;
    const isCron = isValidCronBearerFromHeader(request.headers.get('authorization'));

    const battle = await prisma.battle.findUnique({
      where: { id: battleId },
      include: { participants: true },
    });

    if (!battle) {
      return NextResponse.json({ error: 'Battle nicht gefunden' }, { status: 404 });
    }

    if (!isCron) {
      const session = await getCurrentSession();
      if (!session?.user?.email) {
        return NextResponse.json({ error: 'Nicht autorisiert' }, { status: 401 });
      }
      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
        select: { id: true, role: true },
      });
      if (!user) {
        return NextResponse.json({ error: 'Benutzer nicht gefunden' }, { status: 404 });
      }
      const isParticipant = battle.participants.some((p) => p.userId === user.id);
      const isCreator = battle.creatorId === user.id;
      const isAdmin = user.role === 'ADMIN';
      if (!isParticipant && !isCreator && !isAdmin) {
        return NextResponse.json({ error: 'Nicht autorisiert' }, { status: 403 });
      }
    }

    if (battle.status !== 'FULL' && battle.status !== 'READY') {
      return NextResponse.json({ error: 'Battle kann nicht automatisch gestartet werden' }, { status: 400 });
    }

    if (battle.participants.length < battle.maxParticipants) {
      return NextResponse.json({ error: 'Battle ist nicht voll' }, { status: 400 });
    }

    // Check if autoStartAt has passed
    if (battle.autoStartAt && new Date() < battle.autoStartAt) {
      const remainingMs = battle.autoStartAt.getTime() - Date.now();
      return NextResponse.json({
        error: 'Auto-Start-Zeit noch nicht erreicht',
        remainingMs,
      }, { status: 400 });
    }

    const result = await startBattleLogic(battleId);

    return NextResponse.json({
      success: true,
      ...result,
      message: result.isDraw ? 'Unentschieden!' : 'Battle abgeschlossen!',
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ALREADY_STARTED') {
      return NextResponse.json({ error: 'Battle wurde bereits gestartet' }, { status: 409 });
    }
    console.error('Auto-start error:', error);
    return NextResponse.json({ error: 'Auto-Start fehlgeschlagen' }, { status: 500 });
  }
}

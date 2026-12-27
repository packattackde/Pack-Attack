import { NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import type { FairWeight } from '@/lib/fair-roll';

export async function GET() {
  const session = await getCurrentSession();
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  });
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const opens = await prisma.packOpen.findMany({
    where: { userId: user.id, usedAt: { not: null } },
    orderBy: { usedAt: 'desc' },
    take: 20,
    include: {
      box: { select: { name: true } },
      pulls: {
        orderBy: { fairIndex: 'asc' },
        select: { fairIndex: true, cardId: true, card: { select: { name: true } } },
      },
    },
  });

  return NextResponse.json({
    opens: opens.map((open) => ({
      id: open.id,
      boxId: open.boxId,
      boxName: open.box.name,
      seed: open.seed,
      seedHash: open.seedHash,
      weights: Array.isArray(open.weights) ? (open.weights as FairWeight[]) : [],
      usedAt: open.usedAt?.toISOString() ?? null,
      cards: open.pulls
        .filter((pull) => pull.cardId && pull.fairIndex !== null)
        .map((pull) => ({
          index: pull.fairIndex as number,
          cardId: pull.cardId as string,
          name: pull.card?.name ?? pull.cardId,
        })),
    })),
  });
}

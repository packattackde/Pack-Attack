import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentSession } from '@/lib/auth';
import { prisma, withRetry } from '@/lib/prisma';
import { createFairSeed } from '@/lib/fair-draw';

const commitSchema = z.object({
  boxId: z.string().min(1),
});

/** Lock a seed and return only its hash. The open that follows is the one that reveals the seed. */
export async function POST(request: NextRequest) {
  try {
    const session = await getCurrentSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await withRetry(
      () => prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } }),
      'pack-commit:findUser'
    );
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    const { boxId } = commitSchema.parse(await request.json());
    const box = await prisma.box.findFirst({ where: { id: boxId, isActive: true }, select: { id: true } });
    if (!box) return NextResponse.json({ error: 'Box not found' }, { status: 404 });

    const { seed, seedHash } = createFairSeed();
    const open = await prisma.packOpen.create({
      data: {
        userId: user.id,
        boxId: box.id,
        seed,
        seedHash,
        weights: [],
      },
      select: { id: true, seedHash: true },
    });

    return NextResponse.json({ openId: open.id, seedHash: open.seedHash });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
    }
    console.error('Error locking pack seed:', error);
    return NextResponse.json({ error: 'Failed to lock the draw' }, { status: 500 });
  }
}

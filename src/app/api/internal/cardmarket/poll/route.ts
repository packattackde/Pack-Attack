import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyFulfillmentScriptKey } from '@/lib/fulfillment-script-auth';
import { assertSingleCardmarketGameForLines } from '@/lib/cardmarket-browser/cardmarket-game';
import { isProductCopyLimit } from '@/lib/cardmarket-queue-state';
import {
  claimNextCardmarketJob,
  countQueuedCardmarketOrders,
  failStaleCardmarketClaims,
  findCardmarketCartBlocker,
} from '@/lib/cardmarket-queue';
import { notifyAdminsCardmarketWorkerNeedsAttention } from '@/lib/cardmarket-browser/notify-admin';

export const dynamic = 'force-dynamic';

const WORKER_STATES = ['idle', 'working', 'needs_login', 'bot_check', 'no_browser'] as const;
type WorkerState = (typeof WORKER_STATES)[number];
/** States in which the worker waits for a person. */
const ATTENTION_STATES: ReadonlySet<string> = new Set(['needs_login', 'bot_check', 'no_browser']);
const REALERT_AFTER_MS = 24 * 60 * 60_000;

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

/**
 * Cardmarket worker heartbeat + job hand-out (auth: x-fulfillment-key).
 * Body: { state, host?, username?, message?, claim? }. A job is only handed out when the worker
 * says it is idle (= browser reachable and logged in) and asks for one.
 */
export async function POST(request: Request) {
  if (!verifyFulfillmentScriptKey(request)) {
    return NextResponse.json({ error: 'Invalid fulfillment key' }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  if (typeof body.state !== 'string' || !(WORKER_STATES as readonly string[]).includes(body.state)) {
    return NextResponse.json({ error: 'Unknown worker state' }, { status: 400 });
  }
  const state = body.state as WorkerState;
  const host = text(body.host, 120);
  const username = text(body.username, 120);
  const message = text(body.message, 500);
  const now = new Date();

  await failStaleCardmarketClaims(now);

  const previous = await prisma.cardmarketWorkerStatus.findUnique({ where: { id: 'default' } });
  const needsPerson = ATTENTION_STATES.has(state);
  // Alert once the state was reported twice in a row (ignores a browser that is just restarting),
  // then stay quiet for a day unless the worker recovered in between.
  const shouldAlert =
    needsPerson &&
    previous?.state === state &&
    (!previous.alertedAt || now.getTime() - previous.alertedAt.getTime() > REALERT_AFTER_MS);
  const alertedAt = needsPerson ? (shouldAlert ? now : (previous?.alertedAt ?? null)) : null;

  const loggedIn = state === 'idle' || state === 'working';
  const data = { lastSeenAt: now, host, loggedIn, username, state, message, alertedAt };
  await prisma.cardmarketWorkerStatus.upsert({
    where: { id: 'default' },
    create: { id: 'default', ...data },
    update: data,
  });

  const job = body.claim === true && state === 'idle' ? await claimNextCardmarketJob(now) : null;
  if (job) {
    await prisma.cardmarketWorkerStatus.update({
      where: { id: 'default' },
      data: { state: 'working', message: `Filling the cart for order ${job.orderId}` },
    });
  }

  const [queued, blocker] = await Promise.all([
    countQueuedCardmarketOrders(),
    findCardmarketCartBlocker(),
  ]);

  if (shouldAlert) {
    notifyAdminsCardmarketWorkerNeedsAttention({ state, message, host, queued }).catch((err) =>
      console.error('Cardmarket worker alert email failed:', err)
    );
  }

  let game = 'Magic';
  if (blocker) {
    try {
      game = assertSingleCardmarketGameForLines(blocker.items);
    } catch {
      game = 'Magic';
    }
  }

  return NextResponse.json({
    job,
    queued,
    blockedBy: blocker
      ? {
          orderId: blocker.id,
          game,
          shipping: {
            name: blocker.shippingName,
            street: blocker.shippingAddress,
            city: blocker.shippingCity,
            zip: blocker.shippingZip,
            country: blocker.shippingCountry,
          },
          copyLimit: isProductCopyLimit(blocker.cardmarketLastError ?? ''),
          items: blocker.items.map((item) => ({
            itemId: item.id,
            cardName: item.cardName,
            sourceGame: item.sourceGame,
            setName: item.setName,
            setCode: item.setCode,
            collectorNumber: item.collectorNumber,
            language: item.language,
            cardmarketProductUrl: item.cardmarketProductUrl,
          })),
        }
      : null,
  });
}

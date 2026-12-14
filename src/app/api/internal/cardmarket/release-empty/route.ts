import { NextResponse } from 'next/server';
import { verifyFulfillmentScriptKey } from '@/lib/fulfillment-script-auth';
import { releaseEmptyCartHold } from '@/lib/cardmarket-queue';

export const dynamic = 'force-dynamic';

/**
 * The worker found the cart for a "ready" order empty. Drop that hold so the next order
 * can start. This does not remove anything from a cart.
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

  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId) {
    return NextResponse.json({ error: 'orderId is required' }, { status: 400 });
  }

  const released = await releaseEmptyCartHold(orderId);
  return NextResponse.json({ released });
}

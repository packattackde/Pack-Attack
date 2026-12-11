import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/require-admin';
import { getCardmarketWorkerSnapshot } from '@/lib/cardmarket-queue';

export const dynamic = 'force-dynamic';

/** Kept for old callers; the orders page uses /api/admin/cardmarket/worker. */
export async function GET() {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const worker = await getCardmarketWorkerSnapshot();
  const hasFulfillmentKey = Boolean(process.env.FULFILLMENT_SCRIPT_KEY?.trim());
  return NextResponse.json({
    ready: hasFulfillmentKey && worker.online && worker.loggedIn,
    hasFulfillmentKey,
    worker,
    message: !hasFulfillmentKey
      ? 'Set FULFILLMENT_SCRIPT_KEY in the server .env.'
      : worker.online
        ? (worker.message ?? 'Cardmarket worker is running.')
        : 'Cardmarket worker is offline.',
  });
}

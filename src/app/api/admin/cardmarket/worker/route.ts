import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/require-admin';
import { failStaleCardmarketClaims, getCardmarketWorkerSnapshot } from '@/lib/cardmarket-queue';

export const dynamic = 'force-dynamic';

/** Is the Cardmarket worker alive and logged in, how many orders wait, and what blocks the cart. */
export async function GET() {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  await failStaleCardmarketClaims();
  return NextResponse.json({
    ...(await getCardmarketWorkerSnapshot()),
    hasFulfillmentKey: Boolean(process.env.FULFILLMENT_SCRIPT_KEY?.trim()),
  });
}

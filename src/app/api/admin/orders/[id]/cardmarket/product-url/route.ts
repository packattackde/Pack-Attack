import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import { normalizeCardmarketProductUrl } from '@/lib/cardmarket-browser/product-match';

export const dynamic = 'force-dynamic';

/**
 * Pin an order line to one Cardmarket product page (the exact printing). The worker then buys
 * from that page instead of searching. Send `productUrl: null` to remove the pin.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  let body: { itemId?: unknown; productUrl?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  if (typeof body.itemId !== 'string' || !body.itemId) {
    return NextResponse.json({ error: 'itemId is required' }, { status: 400 });
  }

  let productUrl: string | null = null;
  if (typeof body.productUrl === 'string' && body.productUrl.trim()) {
    productUrl = normalizeCardmarketProductUrl(body.productUrl);
    if (!productUrl) {
      return NextResponse.json(
        {
          error:
            'That is not a Cardmarket card page. Open the exact card on cardmarket.com and copy the address, e.g. https://www.cardmarket.com/en/Pokemon/Products/Singles/<Set>/<Card>.',
        },
        { status: 400 }
      );
    }
  }

  const updated = await prisma.orderItem.updateMany({
    where: { id: body.itemId, orderId: id },
    data: { cardmarketProductUrl: productUrl },
  });
  if (updated.count !== 1) {
    return NextResponse.json({ error: 'Order item not found' }, { status: 404 });
  }

  return NextResponse.json({ success: true, itemId: body.itemId, cardmarketProductUrl: productUrl });
}

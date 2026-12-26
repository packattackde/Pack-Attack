import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import { buyingDeskState } from '@/lib/cardmarket-buying-desk';
import {
  deleteCardmarketInvoice,
  readCardmarketInvoice,
  saveCardmarketInvoice,
} from '@/lib/cardmarket-invoice-store';

export const dynamic = 'force-dynamic';

/** Download the Cardmarket invoice stored on this customer order. Admin only. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    select: { cardmarketInvoiceFile: true, cardmarketInvoiceName: true },
  });
  if (!order?.cardmarketInvoiceFile) {
    return NextResponse.json({ error: 'No invoice saved' }, { status: 404 });
  }
  const stored = await readCardmarketInvoice(order.cardmarketInvoiceFile);
  if (!stored) {
    return NextResponse.json({ error: 'Invoice file is missing' }, { status: 404 });
  }
  const downloadName = order.cardmarketInvoiceName || 'cardmarket-invoice';
  return new NextResponse(new Uint8Array(stored.buffer), {
    headers: {
      'Content-Type': stored.contentType,
      'Content-Disposition': `inline; filename="${downloadName}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}

/** Save the Cardmarket invoice or order confirmation on this customer order. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  if (buyingDeskState(order) === 'idle') {
    return NextResponse.json({ error: 'Prepare the buy list first.' }, { status: 400 });
  }

  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Choose a PDF, PNG, or JPG invoice.' }, { status: 400 });
  }

  try {
    const saved = await saveCardmarketInvoice(id, file.name, Buffer.from(await file.arrayBuffer()));
    await deleteCardmarketInvoice(order.cardmarketInvoiceFile);
    const updated = await prisma.order.update({
      where: { id },
      data: {
        cardmarketInvoiceFile: saved.fileName,
        cardmarketInvoiceName: saved.originalName,
        cardmarketInvoiceUploadedAt: new Date(),
      },
    });
    return NextResponse.json({
      success: true,
      cardmarketInvoiceName: updated.cardmarketInvoiceName,
      cardmarketInvoiceUploadedAt: updated.cardmarketInvoiceUploadedAt?.toISOString() ?? null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save the invoice';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

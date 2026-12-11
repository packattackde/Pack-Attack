import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import { serializeInvoice } from '@/lib/invoices/serialize';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const invoice = await prisma.invoice.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, email: true, name: true } },
      events: { orderBy: { createdAt: 'desc' } },
      creditNotes: {
        select: { id: true, invoiceNumber: true, grossAmount: true, issuedAt: true },
      },
    },
  });

  if (!invoice) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  return NextResponse.json({ invoice: serializeInvoice(invoice) });
}
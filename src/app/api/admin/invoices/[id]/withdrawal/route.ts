import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/admin/require-admin';
import { linkInvoiceWithdrawal } from '@/lib/invoices/refund';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  note: z.string().min(1).max(2000),
});

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const admin = await prisma.user.findUnique({
    where: { email: auth.session.user.email! },
    select: { id: true },
  });
  if (!admin) {
    return NextResponse.json({ error: 'Admin user not found' }, { status: 404 });
  }

  const { id } = await params;
  const { note } = bodySchema.parse(await request.json());
  const invoice = await linkInvoiceWithdrawal(id, note, admin.id);
  return NextResponse.json({ success: true, invoiceId: invoice.id });
}
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/admin/require-admin';
import { createManualCreditNote } from '@/lib/invoices/refund';
import { prisma } from '@/lib/prisma';
import { serializeInvoice } from '@/lib/invoices/serialize';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  parentInvoiceId: z.string().min(1),
  grossAmount: z.number().positive(),
  lineDescription: z.string().min(1).max(500),
  sendEmail: z.boolean().optional(),
});

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const admin = await prisma.user.findUnique({
    where: { email: auth.session.user.email! },
    select: { id: true },
  });
  if (!admin) {
    return NextResponse.json({ error: 'Admin user not found' }, { status: 404 });
  }

  const body = bodySchema.parse(await request.json());
  const credit = await createManualCreditNote({
    ...body,
    adminId: admin.id,
  });

  return NextResponse.json({ success: true, invoice: serializeInvoice(credit) });
}
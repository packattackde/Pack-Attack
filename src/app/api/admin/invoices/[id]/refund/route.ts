import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/admin/require-admin';
import { processInvoiceRefund } from '@/lib/invoices/refund';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  full: z.boolean().optional(),
  amountEur: z.number().positive().optional(),
  reason: z.string().max(500).optional(),
  skipProvider: z.boolean().optional(),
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
  const body = bodySchema.parse(await request.json());

  try {
    const result = await processInvoiceRefund({
      invoiceId: id,
      full: body.full,
      amountEur: body.amountEur,
      reason: body.reason,
      skipProvider: body.skipProvider,
      adminId: admin.id,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'REFUND_FAILED';
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }
}
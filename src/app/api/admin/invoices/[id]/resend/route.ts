import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/require-admin';
import { deliverInvoiceEmail } from '@/lib/invoices/service';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const result = await deliverInvoiceEmail(id);
  return NextResponse.json({
    success: result.success,
    error: result.error,
  });
}
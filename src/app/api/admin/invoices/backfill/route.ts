import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/require-admin';
import { backfillInvoices } from '@/lib/invoices/service';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => ({}));
  const limit = Math.min(Number(body.limit ?? 500), 2000);
  const result = await backfillInvoices(limit);
  return NextResponse.json({ success: true, ...result });
}
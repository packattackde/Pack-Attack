import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';
import { serializeInvoice } from '@/lib/invoices/serialize';
import type { InvoiceStatus, InvoiceType } from '@prisma/client';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q')?.trim() || '';
  const status = searchParams.get('status') as InvoiceStatus | null;
  const type = searchParams.get('type') as InvoiceType | null;
  const limit = Math.min(Number(searchParams.get('limit') || 50), 200);
  const cursor = searchParams.get('cursor');

  const where = {
    ...(status ? { status } : {}),
    ...(type ? { type } : {}),
    ...(q
      ? {
          OR: [
            { invoiceNumber: { contains: q, mode: 'insensitive' as const } },
            { customerEmail: { contains: q, mode: 'insensitive' as const } },
            { customerName: { contains: q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };

  const rows = await prisma.invoice.findMany({
    where,
    orderBy: { issuedAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      user: { select: { id: true, email: true, name: true } },
    },
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? items[items.length - 1]?.id : null;

  return NextResponse.json({
    invoices: items.map(serializeInvoice),
    nextCursor,
  });
}
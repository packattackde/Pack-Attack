import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';

export const dynamic = 'force-dynamic';

function csvEscape(value: string) {
  if (value.includes('"') || value.includes(',') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const from = searchParams.get('from');
  const to = searchParams.get('to');

  const issuedAt =
    from || to
      ? {
          ...(from ? { gte: new Date(from) } : {}),
          ...(to ? { lte: new Date(to) } : {}),
        }
      : undefined;

  const rows = await prisma.invoice.findMany({
    where: issuedAt ? { issuedAt } : undefined,
    orderBy: { issuedAt: 'asc' },
    include: { user: { select: { email: true } } },
  });

  const header = [
    'invoiceNumber',
    'type',
    'status',
    'issuedAt',
    'customerEmail',
    'grossAmount',
    'netAmount',
    'vatAmount',
    'refundedAmount',
    'paymentProvider',
    'providerReference',
  ].join(',');

  const lines = rows.map((r) =>
    [
      r.invoiceNumber,
      r.type,
      r.status,
      r.issuedAt.toISOString(),
      r.customerEmail,
      r.grossAmount.toString(),
      r.netAmount.toString(),
      r.vatAmount.toString(),
      r.refundedAmount.toString(),
      r.paymentProvider,
      r.providerReference ?? '',
    ]
      .map((c) => csvEscape(String(c)))
      .join(',')
  );

  const body = [header, ...lines].join('\n');

  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="invoices-export.csv"`,
    },
  });
}
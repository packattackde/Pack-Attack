import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/admin/require-admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const [monthAgg, refundedAgg, emailFailed, withdrawalCount, totalCount] = await Promise.all([
    prisma.invoice.aggregate({
      where: {
        issuedAt: { gte: startOfMonth },
        type: { not: 'CREDIT_NOTE' },
      },
      _sum: { grossAmount: true, refundedAmount: true },
      _count: true,
    }),
    prisma.invoice.aggregate({
      where: { status: { in: ['REFUNDED', 'PARTIALLY_REFUNDED'] } },
      _sum: { refundedAmount: true },
      _count: true,
    }),
    prisma.invoice.count({
      where: { lastEmailStatus: 'FAILED' },
    }),
    prisma.invoice.count({ where: { withdrawalLinked: true } }),
    prisma.invoice.count(),
  ]);

  return NextResponse.json({
    monthRevenue: Number(monthAgg._sum.grossAmount ?? 0),
    monthInvoiceCount: monthAgg._count,
    totalRefunded: Number(refundedAgg._sum.refundedAmount ?? 0),
    refundCount: refundedAgg._count,
    emailFailed,
    withdrawalLinked: withdrawalCount,
    totalInvoices: totalCount,
  });
}
import { prisma } from '@/lib/prisma';
import type { InvoiceType, PaymentProvider, Prisma } from '@prisma/client';
import { splitGrossToNetVat } from './vat';
import { sendCustomerInvoiceEmail } from '@/lib/email';

const VAT_RATE = 19;

async function nextInvoiceNumber(type: InvoiceType, issuedAt: Date): Promise<string> {
  const year = issuedAt.getFullYear();
  const prefix = type === 'CREDIT_NOTE' ? 'GS' : 'PF';

  const seq = await prisma.$transaction(async (tx) => {
    const row = await tx.invoiceSequence.upsert({
      where: { year },
      create: { year, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    const num = row.lastNumber;
    return `${prefix}-${year}-${String(num).padStart(5, '0')}`;
  });

  return seq;
}

async function appendEvent(
  invoiceId: string,
  kind: string,
  message: string,
  metadata?: Prisma.InputJsonValue,
  createdByAdminId?: string
) {
  await prisma.invoiceEvent.create({
    data: { invoiceId, kind, message, metadata, createdByAdminId },
  });
}

export async function deliverInvoiceEmail(invoiceId: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: { user: { select: { id: true, name: true } } },
  });
  if (!invoice) throw new Error('INVOICE_NOT_FOUND');

  const result = await sendCustomerInvoiceEmail({
    invoiceId: invoice.id,
    userId: invoice.userId,
    toEmail: invoice.customerEmail,
    customerName: invoice.customerName ?? invoice.user?.name,
    invoiceNumber: invoice.invoiceNumber,
    type: invoice.type,
    lineDescription: invoice.lineDescription,
    grossAmount: Number(invoice.grossAmount),
    netAmount: Number(invoice.netAmount),
    vatAmount: Number(invoice.vatAmount),
    vatRate: Number(invoice.vatRate),
    currency: invoice.currency,
    issuedAt: invoice.issuedAt,
    coinsGranted: invoice.coinsGranted ? Number(invoice.coinsGranted) : null,
  });

  await prisma.invoice.update({
    where: { id: invoiceId },
    data: {
      lastEmailSentAt: new Date(),
      lastEmailStatus: result.success ? 'SENT' : 'FAILED',
    },
  });

  await appendEvent(
    invoiceId,
    result.success ? 'EMAIL_SENT' : 'EMAIL_FAILED',
    result.success ? 'Rechnung per E-Mail versendet' : `E-Mail fehlgeschlagen: ${result.error ?? 'unknown'}`
  );

  return result;
}

type CreateInvoiceInput = {
  type: InvoiceType;
  userId: string | null;
  customerEmail: string;
  customerName?: string | null;
  grossAmount: number;
  lineDescription: string;
  paymentProvider: PaymentProvider;
  providerReference?: string | null;
  transactionId?: string | null;
  orderId?: string | null;
  coinsGranted?: number | null;
  parentInvoiceId?: string | null;
  issuedAt?: Date;
  skipEmail?: boolean;
};

export async function createInvoice(input: CreateInvoiceInput) {
  if (input.transactionId) {
    const existing = await prisma.invoice.findUnique({
      where: { transactionId: input.transactionId },
    });
    if (existing) return existing;
  }
  if (input.orderId) {
    const existing = await prisma.invoice.findUnique({ where: { orderId: input.orderId } });
    if (existing) return existing;
  }

  const issuedAt = input.issuedAt ?? new Date();
  const { net, vat, vatRate } = splitGrossToNetVat(input.grossAmount, VAT_RATE);
  const invoiceNumber = await nextInvoiceNumber(input.type, issuedAt);

  const invoice = await prisma.invoice.create({
    data: {
      invoiceNumber,
      type: input.type,
      userId: input.userId,
      transactionId: input.transactionId ?? undefined,
      orderId: input.orderId ?? undefined,
      customerEmail: input.customerEmail,
      customerName: input.customerName ?? undefined,
      grossAmount: input.grossAmount,
      netAmount: net,
      vatAmount: vat,
      vatRate,
      coinsGranted: input.coinsGranted ?? undefined,
      lineDescription: input.lineDescription,
      paymentProvider: input.paymentProvider,
      providerReference: input.providerReference ?? undefined,
      parentInvoiceId: input.parentInvoiceId ?? undefined,
      issuedAt,
    },
  });

  await appendEvent(invoice.id, 'ISSUED', `Rechnung ${invoiceNumber} erstellt`);

  if (!input.skipEmail && input.grossAmount > 0) {
    try {
      await deliverInvoiceEmail(invoice.id);
    } catch (err) {
      console.error('Invoice email failed:', err);
    }
  }

  return invoice;
}

export async function issueCoinPurchaseInvoice(transactionId: string) {
  const tx = await prisma.transaction.findUnique({
    where: { id: transactionId },
    include: { user: { select: { id: true, email: true, name: true } } },
  });
  if (!tx || tx.status !== 'COMPLETED') return null;

  const gross = Number(tx.amount);
  const provider: PaymentProvider = tx.stripePaymentId
    ? 'STRIPE'
    : tx.paypalOrderId
      ? 'PAYPAL'
      : 'INTERNAL';
  const providerReference = tx.stripePaymentId ?? tx.paypalOrderId ?? null;

  return createInvoice({
    type: 'COIN_PURCHASE',
    userId: tx.userId,
    customerEmail: tx.user.email,
    customerName: tx.user.name,
    grossAmount: gross,
    lineDescription: `PullForge Coins (${Number(tx.coins).toLocaleString('de-DE')} Coins, digitale Leistung)`,
    paymentProvider: provider,
    providerReference,
    transactionId: tx.id,
    coinsGranted: Number(tx.coins),
    issuedAt: tx.timestamp,
  });
}

export async function issueShippingEurInvoice(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { user: { select: { id: true, email: true, name: true } } },
  });
  if (!order || order.shippingMethod !== 'EUROS') return null;

  const gross = Number(order.shippingCost);
  if (gross <= 0) return null;

  return createInvoice({
    type: 'SHIPPING_EUR',
    userId: order.userId,
    customerEmail: order.shippingEmail,
    customerName: order.shippingName,
    grossAmount: gross,
    lineDescription: `Versandkosten Kartenbestellung #${order.id.slice(-8).toUpperCase()}`,
    paymentProvider: 'INTERNAL',
    orderId: order.id,
    issuedAt: order.createdAt,
  });
}

export async function backfillInvoices(limit = 500) {
  const transactions = await prisma.transaction.findMany({
    where: { status: 'COMPLETED', invoice: null },
    orderBy: { timestamp: 'asc' },
    take: limit,
    select: { id: true },
  });

  let created = 0;
  for (const t of transactions) {
    const inv = await issueCoinPurchaseInvoice(t.id);
    if (inv) created += 1;
  }

  const orders = await prisma.order.findMany({
    where: { shippingMethod: 'EUROS', invoice: null },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: { id: true },
  });

  for (const o of orders) {
    const inv = await issueShippingEurInvoice(o.id);
    if (inv) created += 1;
  }

  return { created, scanned: transactions.length + orders.length };
}
import { prisma } from '@/lib/prisma';
import { createStripeRefund, resolveStripePaymentIntent } from '@/lib/stripe';
import { refundPayPalCapture, resolvePayPalCaptureId } from '@/lib/paypal';
import { createInvoice, deliverInvoiceEmail } from './service';
import type { Invoice } from '@prisma/client';

function refundableRemaining(invoice: Invoice) {
  return Math.max(0, Number(invoice.grossAmount) - Number(invoice.refundedAmount));
}

async function appendEvent(
  invoiceId: string,
  kind: string,
  message: string,
  metadata?: object,
  adminId?: string
) {
  await prisma.invoiceEvent.create({
    data: {
      invoiceId,
      kind,
      message,
      metadata: metadata ?? undefined,
      createdByAdminId: adminId,
    },
  });
}

export async function processInvoiceRefund(params: {
  invoiceId: string;
  amountEur?: number;
  full?: boolean;
  adminId: string;
  skipProvider?: boolean;
  reason?: string;
}) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: params.invoiceId },
    include: { transaction: true },
  });
  if (!invoice) throw new Error('INVOICE_NOT_FOUND');
  if (invoice.type === 'CREDIT_NOTE') throw new Error('CREDIT_NOTE_NOT_REFUNDABLE');

  const remaining = refundableRemaining(invoice);
  if (remaining <= 0) throw new Error('ALREADY_REFUNDED');

  const amount =
    params.full || params.amountEur == null
      ? remaining
      : Math.min(params.amountEur, remaining);

  if (amount <= 0) throw new Error('INVALID_AMOUNT');

  if (!params.skipProvider && invoice.paymentProvider === 'STRIPE' && invoice.providerReference) {
    const pi = await resolveStripePaymentIntent(invoice.providerReference);
    if (!pi) throw new Error('STRIPE_PI_NOT_FOUND');
    await createStripeRefund(pi, amount, params.reason);
  } else if (!params.skipProvider && invoice.paymentProvider === 'PAYPAL' && invoice.providerReference) {
    const captureId = await resolvePayPalCaptureId(invoice.providerReference);
    if (!captureId) throw new Error('PAYPAL_CAPTURE_NOT_FOUND');
    await refundPayPalCapture(captureId, amount, params.reason);
  }

  const newRefunded = Number(invoice.refundedAmount) + amount;
  const gross = Number(invoice.grossAmount);
  const newStatus =
    newRefunded >= gross - 0.001
      ? 'REFUNDED'
      : 'PARTIALLY_REFUNDED';

  await prisma.$transaction(async (tx) => {
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        refundedAmount: newRefunded,
        status: newStatus,
      },
    });

    if (
      params.full &&
      invoice.transactionId &&
      invoice.transaction &&
      invoice.type === 'COIN_PURCHASE'
    ) {
      const tr = invoice.transaction;
      const coinsToRemove = Number(tr.coins);
      const user = await tx.user.findUnique({ where: { id: tr.userId } });
      if (user) {
        const deduct = Math.min(coinsToRemove, Number(user.coins));
        if (deduct > 0) {
          await tx.user.update({
            where: { id: tr.userId },
            data: { coins: { decrement: deduct } },
          });
        }
      }
      await tx.transaction.update({
        where: { id: tr.id },
        data: { status: 'REFUNDED' },
      });
    }
  });

  const kind = params.full || amount >= remaining - 0.001 ? 'REFUND_FULL' : 'REFUND_PARTIAL';
  await appendEvent(
    invoice.id,
    kind,
    `Erstattung ${amount.toFixed(2)} EUR${params.reason ? ` — ${params.reason}` : ''}`,
  { amount, provider: invoice.paymentProvider },
    params.adminId
  );

  return { amount, status: newStatus };
}

export async function createManualCreditNote(params: {
  parentInvoiceId: string;
  grossAmount: number;
  lineDescription: string;
  adminId: string;
  sendEmail?: boolean;
}) {
  const parent = await prisma.invoice.findUnique({ where: { id: params.parentInvoiceId } });
  if (!parent) throw new Error('PARENT_NOT_FOUND');

  const credit = await createInvoice({
    type: 'CREDIT_NOTE',
    userId: parent.userId,
    customerEmail: parent.customerEmail,
    customerName: parent.customerName,
    grossAmount: params.grossAmount,
    lineDescription: params.lineDescription,
    paymentProvider: 'NONE',
    parentInvoiceId: parent.id,
    skipEmail: true,
  });

  if (params.sendEmail !== false) {
    await deliverInvoiceEmail(credit.id);
  }

  await appendEvent(
    parent.id,
    'CREDIT_NOTE',
    `Gutschrift ${credit.invoiceNumber} erstellt`,
    { creditNoteId: credit.id },
    params.adminId
  );

  return credit;
}

export async function linkInvoiceWithdrawal(invoiceId: string, note: string, adminId: string) {
  const invoice = await prisma.invoice.update({
    where: { id: invoiceId },
    data: {
      withdrawalLinked: true,
      withdrawalNote: note,
      status: 'WITHDRAWAL_PENDING',
    },
  });

  await appendEvent(
    invoiceId,
    'WITHDRAWAL_LINKED',
    note || 'Widerruf verknüpft',
    undefined,
    adminId
  );

  return invoice;
}
import type { Invoice, InvoiceEvent, User } from '@prisma/client';

type InvoiceWithRelations = Invoice & {
  user?: Pick<User, 'id' | 'email' | 'name'> | null;
  events?: InvoiceEvent[];
  creditNotes?: Pick<Invoice, 'id' | 'invoiceNumber' | 'grossAmount' | 'issuedAt'>[];
};

function dec(v: { toString(): string } | number | null | undefined) {
  if (v == null) return null;
  return Number(typeof v === 'number' ? v : v.toString());
}

export function serializeInvoice(row: InvoiceWithRelations) {
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    type: row.type,
    status: row.status,
    userId: row.userId,
    user: row.user
      ? { id: row.user.id, email: row.user.email, name: row.user.name }
      : undefined,
    transactionId: row.transactionId,
    orderId: row.orderId,
    customerEmail: row.customerEmail,
    customerName: row.customerName,
    currency: row.currency,
    grossAmount: dec(row.grossAmount)!,
    netAmount: dec(row.netAmount)!,
    vatAmount: dec(row.vatAmount)!,
    vatRate: dec(row.vatRate)!,
    refundedAmount: dec(row.refundedAmount)!,
    coinsGranted: dec(row.coinsGranted),
    lineDescription: row.lineDescription,
    paymentProvider: row.paymentProvider,
    providerReference: row.providerReference,
    lastEmailSentAt: row.lastEmailSentAt?.toISOString() ?? null,
    lastEmailStatus: row.lastEmailStatus,
    withdrawalLinked: row.withdrawalLinked,
    withdrawalNote: row.withdrawalNote,
    parentInvoiceId: row.parentInvoiceId,
    issuedAt: row.issuedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    events: row.events?.map((e) => ({
      id: e.id,
      kind: e.kind,
      message: e.message,
      metadata: e.metadata,
      createdByAdminId: e.createdByAdminId,
      createdAt: e.createdAt.toISOString(),
    })),
    creditNotes: row.creditNotes?.map((c) => ({
      id: c.id,
      invoiceNumber: c.invoiceNumber,
      grossAmount: dec(c.grossAmount)!,
      issuedAt: c.issuedAt.toISOString(),
    })),
  };
}
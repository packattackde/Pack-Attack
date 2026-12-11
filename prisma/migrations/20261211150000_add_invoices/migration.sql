-- CreateEnum
CREATE TYPE "InvoiceType" AS ENUM ('COIN_PURCHASE', 'SHIPPING_EUR', 'CREDIT_NOTE');
CREATE TYPE "InvoiceStatus" AS ENUM ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'WITHDRAWAL_PENDING');
CREATE TYPE "PaymentProvider" AS ENUM ('STRIPE', 'PAYPAL', 'INTERNAL', 'NONE');

-- AlterEnum
ALTER TYPE "EmailType" ADD VALUE 'INVOICE';
ALTER TYPE "EmailType" ADD VALUE 'CREDIT_NOTE';

-- CreateTable
CREATE TABLE "InvoiceSequence" (
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "InvoiceSequence_pkey" PRIMARY KEY ("year")
);

CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "type" "InvoiceType" NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'PAID',
    "userId" TEXT NOT NULL,
    "transactionId" TEXT,
    "orderId" TEXT,
    "customerEmail" TEXT NOT NULL,
    "customerName" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "grossAmount" DECIMAL(10,2) NOT NULL,
    "netAmount" DECIMAL(10,2) NOT NULL,
    "vatAmount" DECIMAL(10,2) NOT NULL,
    "vatRate" DECIMAL(5,2) NOT NULL DEFAULT 19,
    "refundedAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "coinsGranted" DECIMAL(12,2),
    "lineDescription" TEXT NOT NULL,
    "paymentProvider" "PaymentProvider" NOT NULL,
    "providerReference" TEXT,
    "lastEmailSentAt" TIMESTAMP(3),
    "lastEmailStatus" "EmailStatus",
    "withdrawalLinked" BOOLEAN NOT NULL DEFAULT false,
    "withdrawalNote" TEXT,
    "parentInvoiceId" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InvoiceEvent" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" JSONB,
    "createdByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceEvent_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "EmailLog" ADD COLUMN "invoiceId" TEXT;

CREATE UNIQUE INDEX "Invoice_invoiceNumber_key" ON "Invoice"("invoiceNumber");
CREATE UNIQUE INDEX "Invoice_transactionId_key" ON "Invoice"("transactionId");
CREATE UNIQUE INDEX "Invoice_orderId_key" ON "Invoice"("orderId");
CREATE INDEX "Invoice_userId_idx" ON "Invoice"("userId");
CREATE INDEX "Invoice_status_idx" ON "Invoice"("status");
CREATE INDEX "Invoice_type_idx" ON "Invoice"("type");
CREATE INDEX "Invoice_issuedAt_idx" ON "Invoice"("issuedAt");
CREATE INDEX "Invoice_customerEmail_idx" ON "Invoice"("customerEmail");
CREATE INDEX "InvoiceEvent_invoiceId_idx" ON "InvoiceEvent"("invoiceId");
CREATE INDEX "InvoiceEvent_createdAt_idx" ON "InvoiceEvent"("createdAt");
CREATE INDEX "EmailLog_invoiceId_idx" ON "EmailLog"("invoiceId");

ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_parentInvoiceId_fkey" FOREIGN KEY ("parentInvoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "InvoiceEvent" ADD CONSTRAINT "InvoiceEvent_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailLog" ADD CONSTRAINT "EmailLog_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
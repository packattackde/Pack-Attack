-- Buying desk: a person claims the order, marks each card, and stores the Cardmarket invoice.
ALTER TABLE "Order" ADD COLUMN "cardmarketClaimedById" TEXT;
ALTER TABLE "Order" ADD COLUMN "cardmarketClaimedByName" TEXT;
ALTER TABLE "Order" ADD COLUMN "cardmarketClaimedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "cardmarketInvoiceFile" TEXT;
ALTER TABLE "Order" ADD COLUMN "cardmarketInvoiceName" TEXT;
ALTER TABLE "Order" ADD COLUMN "cardmarketInvoiceUploadedAt" TIMESTAMP(3);

ALTER TABLE "OrderItem" ADD COLUMN "cardmarketBuyStatus" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "cardmarketBoughtAt" TIMESTAMP(3);

-- Cardmarket queue state on orders
ALTER TABLE "Order" ADD COLUMN "cardmarketStartedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "cardmarketPaidAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "cardmarketResult" JSONB;

-- Exact printing on order lines
ALTER TABLE "OrderItem" ADD COLUMN "sourceGame" "CardGame";
ALTER TABLE "OrderItem" ADD COLUMN "setName" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "setCode" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "collectorNumber" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "rarity" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "cardmarketProductUrl" TEXT;

-- Worker heartbeat (single row)
CREATE TABLE "CardmarketWorkerStatus" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "host" TEXT,
    "loggedIn" BOOLEAN NOT NULL DEFAULT false,
    "username" TEXT,
    "state" TEXT NOT NULL DEFAULT 'idle',
    "message" TEXT,
    "alertedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardmarketWorkerStatus_pkey" PRIMARY KEY ("id")
);

-- Backfill printing for existing order lines. The pull rows are deleted at checkout, so match the
-- line to a card by name + image (the image URL identifies the printing). Only fills the new,
-- still-empty columns; lines without a match stay NULL and fall back to name-only matching.
UPDATE "OrderItem" oi
SET "sourceGame" = c."sourceGame",
    "setName" = c."setName",
    "setCode" = c."setCode",
    "collectorNumber" = c."collectorNumber",
    "rarity" = c."rarity"
FROM (
    SELECT DISTINCT ON ("name", "imageUrlGatherer")
           "name", "imageUrlGatherer", "sourceGame", "setName", "setCode", "collectorNumber", "rarity"
    FROM "Card"
    ORDER BY "name", "imageUrlGatherer", "createdAt" DESC
) c
WHERE oi."setName" IS NULL
  AND oi."cardImage" IS NOT NULL
  AND c."name" = oi."cardName"
  AND c."imageUrlGatherer" = oi."cardImage";

-- Orders that were sent to Cardmarket under the old PC-bridge flow and never finished would look
-- "queued" to the new worker and start on their own. Park them as failed so an admin decides.
UPDATE "Order"
SET "cardmarketLastError" = 'Sent to Cardmarket before the queue worker existed and never finished. Click Retry to queue it again.'
WHERE "cardmarketQueuedAt" IS NOT NULL
  AND "cardmarketPreparedAt" IS NULL
  AND "cardmarketLastError" IS NULL;

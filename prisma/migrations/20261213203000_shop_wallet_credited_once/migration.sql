-- One delivery credits a shop once. Orders already delivered or paid out stay marked.
ALTER TABLE "ShopBoxOrder" ADD COLUMN "shopWalletCredited" BOOLEAN NOT NULL DEFAULT false;

UPDATE "ShopBoxOrder"
SET "shopWalletCredited" = true
WHERE status IN ('DELIVERED', 'PAYOUT_REQUESTED', 'PAID_OUT');

-- Language of the printing (Cardmarket names: English, German, ...).
-- Existing rows are English: the catalog names are English and no language was stored before.
ALTER TABLE "Card" ADD COLUMN "language" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "language" TEXT;

UPDATE "Card" SET "language" = 'English' WHERE "language" IS NULL;
UPDATE "OrderItem" SET "language" = 'English' WHERE "language" IS NULL;

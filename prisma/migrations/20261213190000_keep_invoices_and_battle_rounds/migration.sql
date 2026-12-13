-- Keep invoices when an admin deletes the user. Email and name stay on the invoice.
ALTER TABLE "Invoice" DROP CONSTRAINT "Invoice_userId_fkey";
ALTER TABLE "Invoice" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Deleting a box must not remove battle rounds that used it.
ALTER TABLE "BattleRoundBox" DROP CONSTRAINT "BattleRoundBox_boxId_fkey";
ALTER TABLE "BattleRoundBox" ADD CONSTRAINT "BattleRoundBox_boxId_fkey" FOREIGN KEY ("boxId") REFERENCES "Box"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

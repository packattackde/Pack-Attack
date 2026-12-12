-- CreateEnum
CREATE TYPE "BattlePrivacy" AS ENUM ('PUBLIC', 'PRIVATE');

-- WinCondition never appeared in an earlier migration: the initial Battle table only had a
-- boolean "shareMode". Create the enum with every value this migration was meant to end on
-- (including SHARE_MODE and JACKPOT), then add the column and backfill from shareMode.
CREATE TYPE "WinCondition" AS ENUM ('HIGHEST', 'LOWEST', 'SHARE_MODE', 'JACKPOT');

ALTER TABLE "Battle" ADD COLUMN "winCondition" "WinCondition" NOT NULL DEFAULT 'HIGHEST';

UPDATE "Battle"
SET "winCondition" = 'SHARE_MODE'
WHERE "shareMode" = true;

ALTER TABLE "Battle" DROP COLUMN "shareMode";

-- AlterTable
ALTER TABLE "Battle" ADD COLUMN "privacy" "BattlePrivacy" NOT NULL DEFAULT 'PUBLIC';

-- Lobby expiry, auto-start, and pull transfer are used by the battle app and were never
-- added by an earlier migration.
ALTER TABLE "Battle" ADD COLUMN "lobbyExpiresAt" TIMESTAMP(3);
ALTER TABLE "Battle" ADD COLUMN "autoStartAt" TIMESTAMP(3);
CREATE INDEX "Battle_status_lobbyExpiresAt_idx" ON "Battle"("status", "lobbyExpiresAt");
CREATE INDEX "Battle_status_autoStartAt_idx" ON "Battle"("status", "autoStartAt");

ALTER TABLE "BattlePull" ADD COLUMN "transferredToUserId" TEXT;

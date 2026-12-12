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

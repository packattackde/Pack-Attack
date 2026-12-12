-- Migrate existing battles away from removed / renamed enum values.
-- WinCondition: JACKPOT is folded into HIGHEST before the enum is recreated.
UPDATE "Battle" SET "winCondition" = 'HIGHEST' WHERE "winCondition" = 'JACKPOT';

-- Upside-down meant the lowest total wins. battleMode only chooses which card moves,
-- so the win condition has to change while the old mode label still exists.
UPDATE "Battle" SET "winCondition" = 'LOWEST' WHERE "battleMode"::text = 'UPSIDE_DOWN';

-- Recreate WinCondition enum without JACKPOT
-- Must drop default before changing type, then re-add after
ALTER TABLE "Battle" ALTER COLUMN "winCondition" DROP DEFAULT;
ALTER TYPE "WinCondition" RENAME TO "WinCondition_old";
CREATE TYPE "WinCondition" AS ENUM ('HIGHEST', 'LOWEST', 'SHARE_MODE');
ALTER TABLE "Battle" ALTER COLUMN "winCondition" TYPE "WinCondition" USING "winCondition"::text::"WinCondition";
ALTER TABLE "Battle" ALTER COLUMN "winCondition" SET DEFAULT 'HIGHEST'::"WinCondition";
DROP TYPE "WinCondition_old";

-- Recreate BattleMode as LOWEST_CARD / HIGHEST_CARD.
-- The initial migration created NORMAL / UPSIDE_DOWN / JACKPOT; some databases also had
-- ALL_CARDS / LOWEST_CARD / HIGHEST_CARD from earlier app versions. Map every known label
-- in the USING clause so the cast cannot fail on leftover rows.
ALTER TABLE "Battle" ALTER COLUMN "battleMode" DROP DEFAULT;
ALTER TYPE "BattleMode" RENAME TO "BattleMode_old";
CREATE TYPE "BattleMode" AS ENUM ('LOWEST_CARD', 'HIGHEST_CARD');
ALTER TABLE "Battle" ALTER COLUMN "battleMode" TYPE "BattleMode" USING (
  CASE "battleMode"::text
    WHEN 'LOWEST_CARD' THEN 'LOWEST_CARD'
    WHEN 'HIGHEST_CARD' THEN 'HIGHEST_CARD'
    WHEN 'UPSIDE_DOWN' THEN 'LOWEST_CARD'
    WHEN 'ALL_CARDS' THEN 'LOWEST_CARD'
    WHEN 'NORMAL' THEN 'HIGHEST_CARD'
    WHEN 'JACKPOT' THEN 'HIGHEST_CARD'
    ELSE 'LOWEST_CARD'
  END
)::"BattleMode";
ALTER TABLE "Battle" ALTER COLUMN "battleMode" SET DEFAULT 'LOWEST_CARD'::"BattleMode";
DROP TYPE "BattleMode_old";

-- Recreate BattleStatus with the labels the app writes.
-- Old: WAITING, COUNTDOWN, IN_PROGRESS, FINISHED, CANCELLED.
ALTER TABLE "Battle" ALTER COLUMN "status" DROP DEFAULT;
ALTER TYPE "BattleStatus" RENAME TO "BattleStatus_old";
CREATE TYPE "BattleStatus" AS ENUM ('OPEN', 'FULL', 'READY', 'ACTIVE', 'FINISHED_WIN', 'FINISHED_DRAW', 'CANCELLED');
ALTER TABLE "Battle" ALTER COLUMN "status" TYPE "BattleStatus" USING (
  CASE "status"::text
    WHEN 'OPEN' THEN 'OPEN'
    WHEN 'FULL' THEN 'FULL'
    WHEN 'READY' THEN 'READY'
    WHEN 'ACTIVE' THEN 'ACTIVE'
    WHEN 'FINISHED_WIN' THEN 'FINISHED_WIN'
    WHEN 'FINISHED_DRAW' THEN 'FINISHED_DRAW'
    WHEN 'CANCELLED' THEN 'CANCELLED'
    WHEN 'WAITING' THEN 'OPEN'
    WHEN 'COUNTDOWN' THEN 'READY'
    WHEN 'IN_PROGRESS' THEN 'ACTIVE'
    WHEN 'FINISHED' THEN CASE WHEN "winnerId" IS NULL THEN 'FINISHED_DRAW' ELSE 'FINISHED_WIN' END
    ELSE 'CANCELLED'
  END
)::"BattleStatus";
ALTER TABLE "Battle" ALTER COLUMN "status" SET DEFAULT 'OPEN'::"BattleStatus";
DROP TYPE "BattleStatus_old";

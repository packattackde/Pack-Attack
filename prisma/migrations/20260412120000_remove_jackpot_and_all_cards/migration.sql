-- Migrate existing battles away from removed / renamed enum values.
-- WinCondition: JACKPOT is folded into HIGHEST before the enum is recreated.
UPDATE "Battle" SET "winCondition" = 'HIGHEST' WHERE "winCondition" = 'JACKPOT';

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

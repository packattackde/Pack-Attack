-- Influencer codes: one redeem per user, then coin-purchase Umsatz is attributed to that code.
CREATE TABLE "Influencer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "payoutRate" DECIMAL(5,2) NOT NULL,
    "bonusCoins" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Influencer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Influencer_code_key" ON "Influencer"("code");
CREATE INDEX "Influencer_active_idx" ON "Influencer"("active");

CREATE TABLE "InfluencerRedemption" (
    "id" TEXT NOT NULL,
    "influencerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bonusCoins" DECIMAL(12,2) NOT NULL,
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InfluencerRedemption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InfluencerRedemption_userId_key" ON "InfluencerRedemption"("userId");
CREATE INDEX "InfluencerRedemption_influencerId_idx" ON "InfluencerRedemption"("influencerId");
CREATE INDEX "InfluencerRedemption_redeemedAt_idx" ON "InfluencerRedemption"("redeemedAt");

ALTER TABLE "InfluencerRedemption" ADD CONSTRAINT "InfluencerRedemption_influencerId_fkey" FOREIGN KEY ("influencerId") REFERENCES "Influencer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InfluencerRedemption" ADD CONSTRAINT "InfluencerRedemption_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A pack open locks its seed before the cards are drawn.
CREATE TABLE "PackOpen" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "boxId" TEXT NOT NULL,
    "seed" TEXT NOT NULL,
    "seedHash" TEXT NOT NULL,
    "weights" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "PackOpen_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PackOpen_userId_boxId_usedAt_idx" ON "PackOpen"("userId", "boxId", "usedAt");

ALTER TABLE "PackOpen" ADD CONSTRAINT "PackOpen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PackOpen" ADD CONSTRAINT "PackOpen_boxId_fkey" FOREIGN KEY ("boxId") REFERENCES "Box"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Pull" ADD COLUMN "packOpenId" TEXT;
ALTER TABLE "Pull" ADD COLUMN "fairIndex" INTEGER;

CREATE INDEX "Pull_packOpenId_idx" ON "Pull"("packOpenId");

ALTER TABLE "Pull" ADD CONSTRAINT "Pull_packOpenId_fkey" FOREIGN KEY ("packOpenId") REFERENCES "PackOpen"("id") ON DELETE SET NULL ON UPDATE CASCADE;

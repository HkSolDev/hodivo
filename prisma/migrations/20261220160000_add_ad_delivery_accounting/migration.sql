ALTER TABLE "AdCampaign"
  ADD COLUMN "qualifiedViews" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "qualifiedClicks" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "AdDelivery" (
  "id" UUID NOT NULL,
  "campaignId" UUID NOT NULL,
  "placement" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "viewedAt" TIMESTAMP(3),
  "clickedAt" TIMESTAMP(3),
  CONSTRAINT "AdDelivery_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdDelivery_campaignId_fkey" FOREIGN KEY ("campaignId")
    REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AdDelivery_campaignId_idx" ON "AdDelivery"("campaignId");
CREATE INDEX "AdDelivery_expiresAt_idx" ON "AdDelivery"("expiresAt");

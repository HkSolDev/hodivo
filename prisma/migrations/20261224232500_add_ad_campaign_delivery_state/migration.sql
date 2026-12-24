ALTER TABLE "AdCampaign"
  ADD COLUMN "deliveryState" TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN "pausedAt" TIMESTAMP(3),
  ADD COLUMN "rejectedAt" TIMESTAMP(3),
  ADD COLUMN "rejectedReason" VARCHAR(300),
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "unspentOnDeletePaise" BIGINT;

CREATE INDEX "AdCampaign_deliveryState_deletedAt_idx" ON "AdCampaign"("deliveryState", "deletedAt");
CREATE INDEX "AdCampaign_authUserId_deletedAt_idx" ON "AdCampaign"("authUserId", "deletedAt");

ALTER TABLE "AdCampaign"
  ADD CONSTRAINT "AdCampaign_deliveryState_valid"
  CHECK ("deliveryState" IN ('active', 'paused', 'rejected'));

ALTER TABLE "AdCampaign"
  ADD CONSTRAINT "AdCampaign_rejected_requires_timestamp"
  CHECK ("deliveryState" <> 'rejected' OR "rejectedAt" IS NOT NULL);

ALTER TABLE "AdCampaign"
  ADD CONSTRAINT "AdCampaign_rejectedReason_requires_timestamp"
  CHECK ("rejectedReason" IS NULL OR "rejectedAt" IS NOT NULL);

ALTER TABLE "AdCampaign"
  ADD CONSTRAINT "AdCampaign_rejectedAt_matches_state"
  CHECK ("rejectedAt" IS NULL OR "deliveryState" = 'rejected');

ALTER TABLE "AdCampaign"
  ADD CONSTRAINT "AdCampaign_unspentOnDelete_requires_deletedAt"
  CHECK ("deletedAt" IS NOT NULL OR "unspentOnDeletePaise" IS NULL),
  ADD CONSTRAINT "AdCampaign_unspentOnDelete_non_negative"
  CHECK ("unspentOnDeletePaise" IS NULL OR "unspentOnDeletePaise" >= 0);

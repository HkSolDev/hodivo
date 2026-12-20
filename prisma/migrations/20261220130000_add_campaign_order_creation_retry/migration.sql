ALTER TABLE "AdCampaignPaymentOrder"
  ADD COLUMN "creationAttempt" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "creationRejected" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "AdCampaignPaymentOrder_creationAttempt_positive"
    CHECK ("creationAttempt" > 0),
  ADD CONSTRAINT "AdCampaignPaymentOrder_rejected_without_provider_order"
    CHECK (NOT "creationRejected" OR "providerOrderId" IS NULL);

-- These locks block ad serving and checkout; fail fast instead of queueing them.
-- lock_timeout does not limit a scan, so new checks are added NOT VALID here and
-- the next migration validates them without blocking writes.
-- Prisma does not wrap a migration in a transaction, and SET LOCAL needs one.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TYPE "AdCampaignPaymentPurpose" AS ENUM ('CAMPAIGN', 'TOPUP');

ALTER TABLE "AdCampaignPaymentOrder"
  ADD COLUMN "purpose" "AdCampaignPaymentPurpose" NOT NULL DEFAULT 'CAMPAIGN',
  ADD COLUMN "authUserId" TEXT,
  ALTER COLUMN "campaignId" DROP NOT NULL,
  ADD CONSTRAINT "AdCampaignPaymentOrder_purpose_check" CHECK (
    ("purpose" = 'CAMPAIGN' AND "campaignId" IS NOT NULL)
    OR ("purpose" = 'TOPUP' AND "campaignId" IS NULL AND "authUserId" IS NOT NULL)
  ) NOT VALID;

ALTER TABLE "AdCampaign" DROP CONSTRAINT "AdCampaign_reserve_check";

-- Only a campaign seeded by hand can hold more than its budget. Even a NOT VALID
-- check would then refuse to charge its views, so raise the budget to match.
UPDATE "AdCampaign" SET "budgetPaise" = "fundedPaise"
WHERE "fundedPaise" > "budgetPaise";

-- A release leaves "fundedPaise" equal to "spentPaise", which can be under 100
-- paise or below the budget of an older directly paid campaign.
ALTER TABLE "AdCampaign"
  ADD CONSTRAINT "AdCampaign_reserve_check" CHECK (
    "spentPaise" >= 0 AND "spentPaise" <= "fundedPaise"
    AND "fundedPaise" <= "budgetPaise"
    AND ("razorpayPaymentId" IS NULL OR "razorpayOrderId" IS NOT NULL)
  ) NOT VALID;

CREATE TABLE "AdCampaignBudgetRequest" (
    "campaignId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "budgetPaise" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdCampaignBudgetRequest_pkey" PRIMARY KEY ("campaignId", "requestId"),
    CONSTRAINT "AdCampaignBudgetRequest_campaignId_fkey" FOREIGN KEY ("campaignId")
        REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

COMMIT;

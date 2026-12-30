-- These locks block ad serving and checkout; fail fast instead of queueing them.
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
  );

-- A release leaves "fundedPaise" equal to "spentPaise", which can be any amount:
-- under 100 paise, or below the budget of an older directly paid campaign.
ALTER TABLE "AdCampaign"
  DROP CONSTRAINT "AdCampaign_reserve_check",
  ADD CONSTRAINT "AdCampaign_reserve_check" CHECK (
    "spentPaise" >= 0 AND "spentPaise" <= "fundedPaise"
    AND "fundedPaise" <= 9007199254740991
    AND ("razorpayPaymentId" IS NULL OR "razorpayOrderId" IS NOT NULL)
  );

COMMIT;

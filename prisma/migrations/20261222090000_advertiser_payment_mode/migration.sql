CREATE TYPE "AdCampaignPaymentMode" AS ENUM ('TEST', 'LIVE');

ALTER TABLE "AdCampaignPaymentOrder"
ADD COLUMN "mode" "AdCampaignPaymentMode" NOT NULL DEFAULT 'TEST';

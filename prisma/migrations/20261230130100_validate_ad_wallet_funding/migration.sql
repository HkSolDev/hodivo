-- Reads both tables without blocking reads or writes.
ALTER TABLE "AdCampaignPaymentOrder" VALIDATE CONSTRAINT "AdCampaignPaymentOrder_purpose_check";
ALTER TABLE "AdCampaign" VALIDATE CONSTRAINT "AdCampaign_reserve_check";

ALTER TABLE "AdCampaign"
  ADD COLUMN "razorpayOrderId" TEXT,
  ADD COLUMN "razorpayPaymentId" TEXT,
  ADD COLUMN "fundedPaise" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "spentPaise" BIGINT NOT NULL DEFAULT 0,
  ADD CONSTRAINT "AdCampaign_reserve_check" CHECK (
    "spentPaise" >= 0 AND "spentPaise" <= "fundedPaise"
    AND (
      ("razorpayPaymentId" IS NULL AND "fundedPaise" = 0)
      OR ("razorpayPaymentId" IS NOT NULL AND "razorpayOrderId" IS NOT NULL
          AND "fundedPaise" = "budgetPaise")
    )
  );

CREATE UNIQUE INDEX "AdCampaign_razorpayOrderId_key" ON "AdCampaign"("razorpayOrderId");
CREATE UNIQUE INDEX "AdCampaign_razorpayPaymentId_key" ON "AdCampaign"("razorpayPaymentId");

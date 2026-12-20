ALTER TABLE "AdCampaign"
  DROP CONSTRAINT "AdCampaign_reserve_check",
  ADD CONSTRAINT "AdCampaign_reserve_check" CHECK (
    "spentPaise" >= 0 AND "spentPaise" <= "fundedPaise"
    AND (
      ("razorpayPaymentId" IS NULL
        AND ("fundedPaise" = 0
          OR "fundedPaise" BETWEEN 100 AND 9007199254740991))
      OR ("razorpayPaymentId" IS NOT NULL AND "razorpayOrderId" IS NOT NULL
        AND "fundedPaise" = "budgetPaise")
    )
  );

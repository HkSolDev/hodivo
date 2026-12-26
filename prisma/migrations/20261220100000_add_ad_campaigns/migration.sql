CREATE TABLE "AdCampaign" (
    "id" UUID NOT NULL,
    "authUserId" TEXT NOT NULL,
    "draftId" UUID NOT NULL,
    "creative" JSONB NOT NULL,
    "budgetPaise" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdCampaign_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AdCampaign_budgetPaise_check" CHECK ("budgetPaise" BETWEEN 100 AND 9007199254740991),
    CONSTRAINT "AdCampaign_authUserId_fkey" FOREIGN KEY ("authUserId")
        REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AdCampaign_authUserId_draftId_key" ON "AdCampaign"("authUserId", "draftId");

BEGIN;

-- CreateEnum
CREATE TYPE "AdCampaignPaymentOrderStatus" AS ENUM ('created', 'attempted', 'paid');

-- CreateEnum
CREATE TYPE "AdCampaignPaymentAttemptStatus" AS ENUM ('created', 'authorized', 'captured', 'refunded', 'failed');

-- CreateTable
CREATE TABLE "AdCampaignPaymentOrder" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "receipt" VARCHAR(40) NOT NULL,
    "providerOrderId" TEXT,
    "amountPaise" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "providerStatus" "AdCampaignPaymentOrderStatus",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdCampaignPaymentOrder_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AdCampaignPaymentOrder_receipt_check" CHECK (
        char_length(btrim("receipt")) > 0 AND char_length("receipt") <= 40
    ),
    CONSTRAINT "AdCampaignPaymentOrder_providerOrderId_check" CHECK (
        "providerOrderId" IS NULL OR char_length(btrim("providerOrderId")) > 0
    ),
    CONSTRAINT "AdCampaignPaymentOrder_providerState_check" CHECK (
        "providerOrderId" IS NOT NULL OR "providerStatus" IS NULL
    ),
    CONSTRAINT "AdCampaignPaymentOrder_amountPaise_check" CHECK (
        "amountPaise" BETWEEN 100 AND 9007199254740991
    ),
    CONSTRAINT "AdCampaignPaymentOrder_currency_check" CHECK (
        "currency" = 'INR'
    ),
    CONSTRAINT "AdCampaignPaymentOrder_campaignId_fkey" FOREIGN KEY ("campaignId")
        REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AdCampaignPaymentAttempt" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "providerPaymentId" TEXT NOT NULL,
    "providerStatus" "AdCampaignPaymentAttemptStatus" NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdCampaignPaymentAttempt_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AdCampaignPaymentAttempt_providerPaymentId_check" CHECK (
        char_length(btrim("providerPaymentId")) > 0
    ),
    CONSTRAINT "AdCampaignPaymentAttempt_amountPaise_check" CHECK (
        "amountPaise" BETWEEN 1 AND 9007199254740991
    ),
    CONSTRAINT "AdCampaignPaymentAttempt_orderId_fkey" FOREIGN KEY ("orderId")
        REFERENCES "AdCampaignPaymentOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "AdCampaignPaymentOrder_campaignId_key" ON "AdCampaignPaymentOrder"("campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "AdCampaignPaymentOrder_receipt_key" ON "AdCampaignPaymentOrder"("receipt");

-- CreateIndex
CREATE UNIQUE INDEX "AdCampaignPaymentOrder_providerOrderId_key" ON "AdCampaignPaymentOrder"("providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "AdCampaignPaymentAttempt_providerPaymentId_key" ON "AdCampaignPaymentAttempt"("providerPaymentId");

-- CreateIndex
CREATE INDEX "AdCampaignPaymentAttempt_orderId_idx" ON "AdCampaignPaymentAttempt"("orderId");

COMMIT;

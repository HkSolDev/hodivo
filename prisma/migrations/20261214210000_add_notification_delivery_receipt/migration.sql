-- CreateEnum
CREATE TYPE "NotificationDeliveryAttemptOutcome" AS ENUM ('ATTEMPTING', 'ACCEPTED', 'SKIPPED_CAPACITY', 'QUOTA_REJECTED', 'AMBIGUOUS', 'ERROR');

-- AlterTable
ALTER TABLE "NotificationDelivery"
ADD COLUMN "provider" TEXT,
ADD COLUMN "providerMessageId" TEXT,
ADD COLUMN "acceptedAt" TIMESTAMP(3),
ADD COLUMN "reconciliationRequired" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "NotificationDelivery_provider_acceptedAt_idx" ON "NotificationDelivery"("provider", "acceptedAt");

-- CreateTable
CREATE TABLE "NotificationDeliveryAttempt" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "outcome" "NotificationDeliveryAttemptOutcome" NOT NULL,
    "providerMessageId" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationDeliveryAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NotificationDeliveryAttempt_deliveryId_createdAt_idx" ON "NotificationDeliveryAttempt"("deliveryId", "createdAt");

-- AddForeignKey
ALTER TABLE "NotificationDeliveryAttempt" ADD CONSTRAINT "NotificationDeliveryAttempt_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "NotificationDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

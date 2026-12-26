-- AlterTable
ALTER TABLE "SyncOutbox" ADD COLUMN "appliedToSlaveAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "NotificationOutboxEvent" ADD COLUMN "transferredToSlaveAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LocalSyncCheckpoint" (
    "key" TEXT NOT NULL,
    "syncedThrough" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LocalSyncCheckpoint_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "SyncOutbox_entityType_appliedToSlaveAt_createdAt_idx" ON "SyncOutbox"("entityType", "appliedToSlaveAt", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationOutboxEvent_transferredToSlaveAt_createdAt_idx" ON "NotificationOutboxEvent"("transferredToSlaveAt", "createdAt");

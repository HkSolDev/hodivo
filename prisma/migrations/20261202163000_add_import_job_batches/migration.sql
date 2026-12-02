-- CreateEnum
CREATE TYPE "ImportBatchStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ImportItemStatus" AS ENUM ('SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "ImportJobBatch" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "totalItems" INTEGER NOT NULL,
    "status" "ImportBatchStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportJobBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJobItem" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "itemIndex" INTEGER NOT NULL,
    "bundleIndex" INTEGER NOT NULL,
    "postIndex" INTEGER,
    "status" "ImportItemStatus" NOT NULL,
    "action" TEXT,
    "sourceId" TEXT,
    "postId" TEXT,
    "postName" TEXT,
    "errorCode" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportJobItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ImportJobBatch_idempotencyKey_key" ON "ImportJobBatch"("idempotencyKey");

-- CreateIndex
CREATE INDEX "ImportJobItem_batchId_status_idx" ON "ImportJobItem"("batchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ImportJobItem_batchId_itemIndex_key" ON "ImportJobItem"("batchId", "itemIndex");

-- AddForeignKey
ALTER TABLE "ImportJobItem" ADD CONSTRAINT "ImportJobItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportJobBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

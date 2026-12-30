-- The foreign key briefly blocks writes to "AuthUser"; fail fast instead of queueing sign-ins behind it.
-- Prisma does not wrap a migration in a transaction, and SET LOCAL needs one.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TYPE "AdWalletEntryKind" AS ENUM ('TOPUP', 'ALLOCATE', 'RELEASE', 'REFUND', 'ADJUSTMENT');

CREATE TABLE "AdWallet" (
    "authUserId" TEXT NOT NULL,
    "balancePaise" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdWallet_pkey" PRIMARY KEY ("authUserId"),
    CONSTRAINT "AdWallet_balancePaise_check" CHECK ("balancePaise" >= 0),
    CONSTRAINT "AdWallet_authUserId_fkey" FOREIGN KEY ("authUserId")
        REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "AdWalletEntry" (
    "id" UUID NOT NULL,
    "authUserId" TEXT NOT NULL,
    "kind" "AdWalletEntryKind" NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "campaignId" UUID,
    "idempotencyKey" TEXT NOT NULL,
    "balanceAfterPaise" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdWalletEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AdWalletEntry_authUserId_fkey" FOREIGN KEY ("authUserId")
        REFERENCES "AdWallet"("authUserId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AdWalletEntry_idempotencyKey_key" ON "AdWalletEntry"("idempotencyKey");
CREATE INDEX "AdWalletEntry_authUserId_createdAt_idx" ON "AdWalletEntry"("authUserId", "createdAt");

COMMIT;

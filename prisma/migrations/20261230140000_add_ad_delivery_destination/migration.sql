-- This lock blocks ad serving; fail fast instead of queueing it.
-- Prisma does not wrap a migration in a transaction, and SET LOCAL needs one.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Null for deliveries issued before this column: they use the campaign's link.
ALTER TABLE "AdDelivery" ADD COLUMN "destinationUrl" TEXT;

COMMIT;

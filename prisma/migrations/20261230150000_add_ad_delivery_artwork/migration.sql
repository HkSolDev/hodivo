-- This lock blocks ad serving; fail fast instead of queueing it.
-- Prisma does not wrap a migration in a transaction, and SET LOCAL needs one.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Null for text ads and for deliveries issued before this column.
ALTER TABLE "AdDelivery" ADD COLUMN "artworkFile" TEXT;

COMMIT;

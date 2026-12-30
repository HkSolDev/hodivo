-- This lock blocks ad serving; fail fast instead of queueing it.
-- Prisma does not wrap a migration in a transaction, and SET LOCAL needs one.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Null while the ad's stored images exist.
ALTER TABLE "AdCampaign" ADD COLUMN "artworkRemovedAt" TIMESTAMP(3);

COMMIT;

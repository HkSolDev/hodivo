-- This lock blocks ad serving; fail fast instead of queueing it.
-- Prisma does not wrap a migration in a transaction, and SET LOCAL needs one.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Both null while the ad's stored images exist. The first is set before the files
-- are deleted, the second once none is left, so a failed deletion is retried.
ALTER TABLE "AdCampaign"
    ADD COLUMN "artworkRemovedAt" TIMESTAMP(3),
    ADD COLUMN "artworkFilesGoneAt" TIMESTAMP(3);

COMMIT;

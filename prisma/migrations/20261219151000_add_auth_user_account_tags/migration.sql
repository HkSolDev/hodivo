CREATE TYPE "AccountTag" AS ENUM ('STUDENT', 'ADVERTISER');

ALTER TABLE "AuthUser"
    ADD COLUMN "accountTags" "AccountTag"[] NOT NULL DEFAULT ARRAY[]::"AccountTag"[];

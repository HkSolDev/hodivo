-- Separate migration: Postgres cannot use a new enum value in the same transaction.
ALTER TYPE "AccountTag" ADD VALUE IF NOT EXISTS 'GOVERNMENT';
ALTER TYPE "AccountTag" ADD VALUE IF NOT EXISTS 'CORPORATE';

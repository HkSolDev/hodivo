-- The person set the email boxes themselves; nothing automatic changes them after.
ALTER TYPE "AccountTag" ADD VALUE IF NOT EXISTS 'EMAIL_CHOSEN';

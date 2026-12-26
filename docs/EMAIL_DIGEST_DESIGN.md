# Email digest design

Status: design only, written on 2026-12-26. Nothing here is built.

## Who does what

| Where      | Job                                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| Old server | Cron: collects jobs, uploads them to AWS, asks AWS who to email, writes the subject with AI, sends.  |
| AWS        | Runs the site, picks each person's items, records what was sent. Holds the email tables in local DB. |
| Neon       | Users, jobs, saved and applied jobs. No new tables.                                                  |

The old server holds no database password. It holds the digest token, the upload token and the email
provider keys.

## Schedule

- Collection every 6 hours: national jobs plus 4 to 5 states in rotation, trending states first.
- Email at 8 am and 7 pm IST. Past about 250 users, drop to one a day (free limit is about 550 a day).

## Routes on AWS

All need `Authorization: Bearer <DIGEST_TOKEN>`. This is a separate token from `INGEST_TOKEN`, because
these routes return email addresses.

1. `POST /api/admin/email-digest/claim` with `{ "date": "2026-12-27", "slot": "MORNING", "limit": 50 }`
   Picks items for people not yet handled in this slot, records them as `CLAIMED`, and returns
   `userId`, `email`, `name`, the items (title, date, link) and the promotion. A second call for the
   same people returns nothing, so two runs cannot send twice.
2. `POST /api/admin/email-digest/result` with `userId`, `date`, `slot`, `status` (`SENT` or `FAILED`)
   and `provider`. Failed items become available again.

A public unsubscribe route takes a signed link from the email.

## Picking (code, not AI)

Verified email addresses only, unsubscribed people left out. In order:

1. Result or admit card for a saved or applied job.
2. Saved job closing within 3 days (one reminder).
3. New jobs that fit qualification and age (needs a profile).
4. Other new jobs, closing soonest first.

At most 8 items. Nothing new means no email. Closed jobs are never sent. Without a profile, step 3 is
skipped and the email links to the profile page.

## Also try

One per email, in turn, not counted in the 8: photo and signature resize (`/tools/prepare-file`),
mock test, typing practice, previous papers.

## AI

The AI writes the subject and one opening line from the item titles. It never receives names or email
addresses. Job names, dates and links come from the database. If the AI fails, a fixed subject is used.

## Tables (AWS local PostgreSQL)

- `DigestItem`: `userId`, `itemType`, `itemId`, `sendDate`, `slot`, `status`, `provider`, `sentAt`.
  Unique on (`userId`, `itemType`, `itemId`): no job is sent twice to one person.
- `DigestOptOut`: `userId`, `createdAt`.

Delete `DigestItem` rows after 6 months. The server disk had no AWS snapshots on 2026-12-26: set up
backups before relying on these tables.

## When something fails

| Failure                        | What happens                                                            |
| ------------------------------ | ----------------------------------------------------------------------- |
| AWS not reachable              | Nothing is sent; the next slot picks the items up.                      |
| All email providers fail       | Reported as `FAILED`; the items are offered again.                      |
| Old server stops after sending | Items stay `CLAIMED` and are not sent again. A daily report lists them. |
| Daily provider limit reached   | Stop claiming; the rest go first next time.                             |

## Later

Preferred states per user, Telegram channel posts.

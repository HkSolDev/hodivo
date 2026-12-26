# Email digest design

Status: design only, written on 2026-12-26. Nothing here is built.

## Who does what

| Where      | Job                                                                                    |
| ---------- | -------------------------------------------------------------------------------------- |
| Old server | Cron: collects and uploads jobs, asks AWS who to email, picks, writes, sends, records. |
| AWS        | Runs the site. One protected route returns users and their matching items.             |
| Neon       | Users, jobs, saved and applied jobs. No new tables.                                    |

The old server holds no database password. It holds the digest token, the upload token and the email
provider keys. It is planned for about a month, so everything on it runs in Docker and can be moved.

## Schedule

- Collection every 6 hours: national jobs plus 4 to 5 states in rotation, trending states first.
- Email at 8 am and 7 pm IST. Past about 250 users, drop to one a day (free limit is about 550 a day).

## Route on AWS

`GET /api/admin/email-digest?cursor=…`, with `Authorization: Bearer <DIGEST_TOKEN>`. This is a
separate token from `INGEST_TOKEN`, because the route returns email addresses. It returns, in pages,
each verified and subscribed user's `userId`, `email`, `name` and matching items: jobs, exam updates,
results, previous papers and new mock tests, each with its type, id, title, date and link. No second
call is needed for links.

A public unsubscribe route takes a signed link from the email. AWS stores who unsubscribed and leaves
them out.

## When mail goes

Publishing only puts an item on the site. Mail goes at 8 am and 7 pm, with whatever that person has not
received yet.

## Picking (code, not AI)

Verified email addresses only, unsubscribed people left out. In order:

1. Result or admit card for a saved or applied job.
2. Saved job closing within 3 days (one reminder).
3. New jobs that fit qualification and age (needs a profile).
4. Other new jobs, closing soonest first.
5. Other new results and admit cards.

At most 8 items. Nothing new means no email. Closed jobs are never sent. Without a profile, step 3 is
skipped and the email links to the profile page.

## Also try (promotion)

At most 2, below the updates, not counted in the 8. New papers and mock tests come first, those for a
saved or applied exam before others. With none new, photo and signature resize
(`/tools/prepare-file`), typing practice, mock tests and previous papers take turns. No email is sent
with promotion only.

## AI

The AI writes the subject and one opening line from the item titles. It never receives names or email
addresses. Job names, dates and links come from the database. If the AI fails, a fixed subject is used.

## Stored on the old server

One SQLite file in a Docker volume, with two tables.

`Item` is what exists to send: `itemType`, `itemId`, `title`, `link`, `closingDate`, `firstSeenAt`. It is
refreshed from the AWS route, not from what a collection run remembers uploading, so items added by hand
are included and failed uploads are not. `firstSeenAt` shows what each of the 4 daily runs added.

`Sent` is who got what: `userId`, `itemType`, `itemId`, `sendDate`, `slot`, `status`,
`provider`, `sentAt`. Unique on (`userId`, `itemType`, `itemId`). Code checks it, not the AI. Rows are
written as `CLAIMED` before sending, then marked `SENT` or `FAILED`.

A volume keeps the file through restarts and container rebuilds, not through disk failure or a deleted
volume, so copy it off the server daily. When the job moves to another server, move this file with it.
Delete rows after 6 months, not sooner, or an item still open could be sent again.

## When something fails

| Failure                        | What happens                                                            |
| ------------------------------ | ----------------------------------------------------------------------- |
| AWS not reachable              | Nothing is sent; the next slot picks the items up.                      |
| All email providers fail       | Marked `FAILED`; the items are picked again.                            |
| Old server stops after sending | Items stay `CLAIMED` and are not sent again. A daily report lists them. |
| Daily provider limit reached   | Stop; the people not reached go first next time.                        |
| Two runs at once               | A file lock lets only one run; the unique rule blocks repeats.          |

## Later

Preferred states per user, Telegram channel posts.

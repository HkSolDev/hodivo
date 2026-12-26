# Email digest

The design and its reasons are in [docs/EMAIL_DIGEST_DESIGN.md](../../docs/EMAIL_DIGEST_DESIGN.md).

## What is built

`GET /api/admin/email-digest?since=2026-12-27&cursor=…` with `Authorization: Bearer <DIGEST_TOKEN>`.

| File              | Job                                                                  |
| ----------------- | -------------------------------------------------------------------- |
| `digest-route.ts` | Token check, query checks, reply.                                    |
| `digest-items.ts` | Jobs, exam updates, papers and mock tests to send, with their links. |
| `digest-users.ts` | Verified job seekers, 100 a page, with saved and applied job IDs.    |

Reply: `{ items, users, nextCursor }`. Ask again with `cursor=nextCursor` until it is `null`.

`since` defaults to 7 days ago and can be up to 60 days back. Send the launch date on the first runs
so old items are not mailed. Jobs closing within 3 days are included even if published earlier.
Closed jobs are never included.

Set `DIGEST_TOKEN` (32 to 512 letters, digits, `_` or `-`), different from `INGEST_TOKEN`. Without it
the route answers 503.

## Not built yet

The sender on the old server: the send record, picking, the AI subject line, the email and the schedule.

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

## Sender (`sender/`)

Every digest uses the owner's roundup design (from `aptus-ui/scripts/send-roundup-email.ts`): change
the layout only on their request. AGY writes the subject, preview, headline and intro; names, dates
and links come from the database.

| File                | Job                                                               |
| ------------------- | ----------------------------------------------------------------- |
| `run.ts`            | Command line, settings, run lock.                                 |
| `run-digest.ts`     | Fetches items and users, then picks, writes, records and sends.   |
| `pick-items.ts`     | Ranking and limits: 8 updates, 2 papers or mock tests, or a tool. |
| `send-record.ts`    | SQLite file of what exists and who got what.                      |
| `write-email.ts`    | AGY writes the text, Codex checks (or the reverse).               |
| `email-parts.ts`    | Colours, cards, rows and buttons.                                 |
| `share-card.ts`     | WhatsApp and Telegram sharing, community links.                   |
| `email-template.ts` | Lays the email out.                                               |

```bash
node --env-file=.env --import tsx src/email-digest/sender/run.ts                      # dry run
node --env-file=.env --import tsx src/email-digest/sender/run.ts --test-to you@x.com  # one test email
node --env-file=.env --import tsx src/email-digest/sender/run.ts --send               # real users
```

| Setting                  | Meaning                                                         |
| ------------------------ | --------------------------------------------------------------- |
| `DIGEST_API_URL`         | `https://api.hodivo.app`                                        |
| `DIGEST_TOKEN`           | Same value as on AWS.                                           |
| `DIGEST_LAUNCH_DATE`     | `YYYY-MM-DD`. Nothing published earlier is mailed.              |
| `DIGEST_DB_PATH`         | Send record. Default `outputs/email-digest.sqlite`. Back it up. |
| `DIGEST_EMAIL_PROVIDERS` | Default `resend,brevo`. Comma list, tried in order.             |
| `BREVO_API_KEY`          | Or `RESEND_API_KEY` / `MAILTRAP_API_TOKEN` when added.          |
| `NOTIFICATION_FROM`      | `Hodivo Alerts <updates@alerts.hodivo.app>`                     |

A "maybe sent" email stays `CLAIMED` in the `sent` table and is not sent again.

## Not built yet

The Docker setup and the 8 am and 7 pm schedule on the old server, the daily copy of the send record,
and the daily report.

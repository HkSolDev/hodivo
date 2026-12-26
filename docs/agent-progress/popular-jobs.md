# Popular Jobs

Cloudflare Web Analytics provides the page-view counts for Trending and job
cards. The API reads the existing Trending snapshot. Cards show the cumulative
recorded Cloudflare **views** from publication through the application's final
India calendar day, including on closed jobs. Historical coverage depends on
the Cloudflare reporting range and the dates imported.

Trending ranks open, matching jobs before pagination. The worker keeps the
existing weights. It decays daily counts with a three-day half-life, adds three
times the rolling 24-hour count, and adds the existing publication freshness
boost. If a canonical slug and its ID path both have counts, the canonical count
wins. Bare ID paths still work when there is no canonical count.

## Worker settings

| Environment variable                   | Purpose                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------- |
| `CLOUDFLARE_ANALYTICS_TOKEN`           | Server-only API token with Account Analytics Read access for the intended account |
| `CLOUDFLARE_ACCOUNT_ID`                | Account that owns the Hodivo Web Analytics data                                   |
| `CLOUDFLARE_ANALYTICS_HOSTNAME`        | Exact RUM hostname, `hodivo.app`                                                  |
| `JOBS_REDIS_URL`                       | Existing persistent jobs Redis instance                                           |
| `SLAVE_DATABASE_URL` or `DATABASE_URL` | Existing database connection for read-only job lookup                             |

Inject credentials through the existing runtime secret settings. The API and
frontend serving processes do not need the Cloudflare token. The refresh uses
Cloudflare RUM GraphQL with a hostname filter and half-open UTC time bounds.
Cloudflare can sample Web Analytics counts. At 100 groups the worker walks the
same window in ascending path order, filtering strictly after the previous
page. A repeated or out-of-order path, a missing path from the initial capped
query, an exhausted 20-page budget, a malformed payload, GraphQL errors or an
HTTP failure abort the refresh before it writes counts or scores. The previous
ranking keeps its existing one-hour expiry.
[Cloudflare pagination](https://developers.cloudflare.com/analytics/graphql-api/features/pagination/)
[Cloudflare Web Analytics FAQ](https://developers.cloudflare.com/web-analytics/faq/)

## Review and rollout

1. Run the candidate API image as a one-shot dry run with the environment above.
   It reads Redis for existing Cloudflare history, fetches rolling 24-hour and
   daily views, and prints the path count, matched job count, unmatched paths,
   and proposed Trending ranking with the existing scoring formula. It never
   writes to Redis. Compare against the Hodivo Web Analytics dashboard for the
   same hostname and reporting window.

   ```sh
   node --import tsx scripts/refresh-job-visitors.ts --dry-run
   ```

2. After approval, deploy the card renderer before switching the API and worker.
   The renderer uses the API's metric marker and can still render visitor counts
   from the old API during the transition. Record the current API and worker
   images and keep the Redis volume. Stop the old one-shot worker before starting
   the new one. Run the normal command once under the existing lock, verify the
   new snapshots and API metric, and use the same 15-minute cron entry.

   ```cron
   */15 * * * * flock -n /tmp/hodivo-job-visitors.lock docker start --attach hodivo-job-visitors
   ```

   The container runs `node --import tsx scripts/refresh-job-visitors.ts` with
   restart policy disabled. Verify one run per interval, ordering on Popular,
   Views on cards, and the retained final view count on a closed job.

3. To import earlier Cloudflare views, run the command below under that same
   lock, using completed India calendar dates within Cloudflare's available
   retention. A rerun replaces each day's reported count.

   ```sh
   node --import tsx scripts/refresh-job-visitors.ts --backfill FROM THROUGH
   ```

Cloudflare uses `hodivo:jobs:views:daily:v1:<jobId>` for durable history and
`hodivo:jobs:views:24h:v1` for the rolling snapshot. The ranking is published to
`hodivo:jobs:trending:v1`. Vercel visitor history remains in the legacy
`hodivo:jobs:visitors:daily:v1:<jobId>` keys. Keep both namespaces in Redis
backups. The public totals and ranking use Cloudflare data exclusively after
the switch.

## Rollback

Stop the candidate worker under the existing lock and restore the prior API
image to restore legacy card totals. The current renderer reads the restored
API response as visitors. The existing ranking snapshot can remain visible
until its one-hour TTL expires. If the previous worker and its credentials
are still available, restore that worker and run it once under the lock to
replace the Trending scores. Keep both sets of history keys intact.

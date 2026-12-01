# Popular Jobs

Branch `feat/popular-jobs` starts from `988630d` on main. The existing listing cache checkpoint and Vercel Web Analytics integration are in its history. The initial refresh draft remains in its original checkout.

1. The refresh command requests seven days of Vercel visitors grouped by job path. One Redis Lua operation replaces changed counts and removes missing fields. An unchanged snapshot keeps its ranking revision. An invalid or failed query leaves the snapshot alone. The developer verified the manual Vercel query. A request using the scheduled server credential remains a live rollout check.
2. Fastify uses the existing open-job and search filters, sorts matching scored jobs before pagination, and fills with Newest. The first unfiltered page at the standard page sizes uses its own cache entry keyed by the listing revision, visitor revision and IST day. Next asks Fastify on each Popular request so an independent frontend cache cannot hide a newer snapshot. Newest and the deadline sorts remain available. Cards use the existing compact layout and Popular uses visitor counts internally.
3. `pnpm next:build`, `pnpm typecheck`, `pnpm lint`, and Prettier passed. Applied the existing migrations with `pnpm exec prisma migrate deploy --config prisma7.config.ts` to disposable PostgreSQL. Ran `APTUS_TEST_POPULAR_JOBS=1 node --import tsx --test tests/jobs-cache-production.test.ts` with loopback fixture services. Eight tests passed, with the separate job-correction opt-in skipped. The run covered snapshot updates, failure and overlap, ranked pagination, listing changes, IST expiry, stale and missing snapshots, and the rendered Popular page. The final Fastify samples were 14.8 ms cold and 1.5 ms warm. The warm read issued only the listing revision lookup, with zero ranking or card queries.

## Scheduler and backfill handoff

Run `node --import tsx scripts/refresh-job-visitors.ts` from the API image. Configure one dedicated stopped one-shot container on the backend host using the API image, with access to Redis and the public jobs database. Supply the variables below via secret runtime configuration.

- `JOBS_REDIS_URL`
- `SLAVE_DATABASE_URL` or `DATABASE_URL` for the read-only URL-to-job-ID lookup
- `VERCEL_ANALYTICS_TOKEN`
- `VERCEL_PROJECT_ID`
- `VERCEL_TEAM_ID`

Use the public Redis instance with a persistent volume and AOF enabled, as
configured in `docker-compose.yml`. The daily history has no expiration.
Keep that data volume when replacing the worker or Redis container and include
it in backups. Redis also stores the short-lived ranking snapshot.

Before switching the public listing over, run the worker manually to collect
today's traffic. Run the following one-time import with the same image,
environment, and Redis access. Replace the placeholders with the first
available day and the last completed day in India time, both as `YYYY-MM-DD`.

```sh
node --import tsx scripts/refresh-job-visitors.ts --backfill FROM THROUGH
```

Run the import in the same scheduler lock as the regular worker or while the
scheduler is stopped. It imports each date separately and can be re-run for
the same dates. Use the same command to fill gaps after an outage. Keep the
range within the Vercel project's available reporting history. The importer
stores the rows Vercel returns and leaves unavailable days unrecorded.
[Web Analytics API](https://vercel.com/docs/analytics/web-analytics-api)

Schedule a single cron entry once the manual run is verified.

```cron
*/15 * * * * flock -n /tmp/hodivo-job-visitors.lock docker start --attach hodivo-job-visitors
```

Use a container named `hodivo-job-visitors` with the refresh command as its command and restart policy disabled. The API processes do not schedule refreshes. Capture exit status in the host's existing cron logs. HTTP 429 leaves the existing snapshot in place and the next scheduled invocation is the next attempt. Verify the server secret can query the intended project, compare Redis results to Vercel, and check exactly one run per interval. Production installation and activation require approval.

## Visitor labels on job cards

The catalogue reads one batch of visitor counts after it resolves the page of
jobs. Fastify reads just those job IDs and the snapshot freshness fields with
one Redis HMGET. The request uses no-store so an analytics refresh can update
the next visit while the Next.js listing and Redis job entries remain warm.
The rendered card displays positive counts below vacancies and pay. Zero,
missing, expired, and unavailable counts omit the line.

Verified on `feat/job-card-visitors` from merged main `528e5eb`. The production
Next.js build and eight production cache checks passed with disposable PostgreSQL
and Redis. Newest and Popular both changed from six to seven visitors on the
next request. The warm Newest visit ran zero PostgreSQL queries. The base Redis
listing and detail entries were unchanged after refresh. The check also covered
snapshot expiry, missing snapshots, and a simulated Redis delay and recovery.
Chromium verified the label in both sorts at widths of 375, 768, and 1440 px.
Typecheck, lint, and changed-file formatting passed. The separate opt-in
job-edit scenario was skipped. Production rollout and cron remain separate.

## Cumulative visitors and Trending ranking

Implemented on `feat/job-ranking`. The seven-day snapshot has been retired from the worker, public listing, and cards.

### Public behavior

- Show the sum of recorded daily visitor counts from first publication on Hodivo
  through the application deadline. Keep the final total visible after closing.
  Backfill already-published jobs from the Vercel history available for each day.
  Leave unavailable days unknown. The sum can count the same visitor across
  multiple days.
- Rank open jobs using every recorded day. The current scoring function gives
  each day half its original weight after three days and adds three times the
  rolling 24-hour visitor count:
  `sum(daily visitors × 2^(-daysAgo / 3)) + 3 × visitorsLast24Hours`.
  Recent bursts increase the score. As activity ages, its contribution falls.
  A job with zero traffic remains discoverable in Latest.
- Apply the open-job filter and sort by score before pagination. Calendar-date
  deadlines remain open through the end of the specified day in India time.
  Cards show the rank within the selected filters. Popular shows an empty
  result when there is no fresh score snapshot. Latest and the archive still
  display available counts in that case.

### Implemented on the branch

- [Refresh worker](../../scripts/refresh-job-visitors.ts) resolves Vercel job
  URLs to Hodivo database IDs. When both the canonical slug and ID paths have
  counts, the worker prefers the canonical path to avoid counting the same
  visitors twice.
- [Daily refresh](../../src/lib/job-visitor-daily-refresh.ts) queries today so
  far and yesterday's full day in India time. It reconciles yesterday after
  midnight and skips dates after the application deadline. [Redis history](../../src/lib/job-visitor-history.ts)
  keeps one count per job per day. A newer poll replaces that day's count,
  while a late response from an older poll is ignored. For example, yesterday's
  20 plus today's updated 15 gives 35, even if an earlier poll reported 12 today.
- The worker also writes an independent rolling 24-hour snapshot to
  `hodivo:jobs:visitors:24h:v1`. A successful refresh replaces that snapshot.
  The rolling count can reach zero while the stored daily counts are retained.
  The [scoring function](../../src/lib/job-trending-score.ts) is implemented
  and published to Redis for Fastify. The public counts endpoint reads daily
  history for the displayed job IDs. The closed archive uses that same endpoint.
- Backfill requests each completed day in the selected range. If Vercel returns
  an `Others` bucket or fills the response limit, the worker re-queries the
  remaining known job paths in small batches.

### Production verification

After rollout, compare a backfilled job and an actively receiving job with
Vercel, then check that a closed job keeps its count and is absent from
Popular. Confirm the scheduler runs once per interval and that its Redis
volume has persistence enabled. Actual Vercel coverage depends on the
project's retained data.

# Slave DB Read Split & Event-Driven Sync

Neon is Hodivo’s write authority. The API serves user-facing data from a self-hosted PostgreSQL 18 read copy (**`slave-db`**) and local Redis caches where applicable. This avoids a round trip to Neon in US East for normal browsing and reduces consumption of the Neon compute allowance. Session verification, write transactions, and the worker’s fetch of changed rows may still access Neon.

```text
Writes: Backend API → Neon transaction (row + SyncOutbox) → Redis Stream → sync worker → slave-db
Reads:  Frontend → Backend API → local cache where applicable → slave-db (prismaRead)
```

### Verify the routing before release

1. Trace `src/server.ts` → `buildApp()` in `src/app.ts` → route registration → store. In production, show that the API and worker have distinct primary and replica connection settings without printing either URL.
2. Test public reads through normal app startup with a populated replica and an unreachable primary. Exercise cache misses so a cached response cannot hide a wrong database. Test private reads with a verified session and prove another user’s records are unavailable.
3. Check how rows reach the read copy on create, update, and any supported deletion. For existing data, verify backfill before relying on the replica. Check worker application and replica readback because an outbox status of `SENT` confirms Redis publication only.

The mock-test bug came from a default parameter. Startup left the optional database override unset, and the read client defaulted to the primary client. Tests that inject the same client into both slots cannot detect this. Keep public route tests on the default app wiring and give the test distinct connections.

---

## 1. How Reads & Writes Flow

- **Public Reads (`GET /api/jobs`, `GET /api/jobs/:id`, `GET /api/typing/*`, leaderboard):**
  1. `aptus-api` checks **`redis-public`** first (~1–5ms hit).
  2. Cache misses and version checks (`xmin`, `JobsListingRevision`, `TypingCacheRevision`, `TypingAttemptCacheRevision`) query **`prismaRead`** (`SLAVE_DATABASE_URL` → `slave-db`), **never Neon**.
  3. The single-database fallback in `src/db.ts` supports local development. In production, a missing or matching `SLAVE_DATABASE_URL` is a deployment error.
- **Mock tests:** The public catalogue, exam pages, and practice sets query `prismaRead` directly. Attempt creation, answer saves, submission, and retry write to Neon and record a `MOCK_TEST_ATTEMPT` outbox event in the same transaction. The worker copies attempt snapshots and results to the replica. Signed-in users can resume saved attempts or review results from **Mock test history** in the account menu or on the profile page. History and resume query the replica and are scoped to the signed-in owner. A recent save becomes visible when the worker applies its event.
- **Writes (Ingest, Reviewed Publish, Batch Import, Mock Test Imports, Typing Imports, Typing Attempts):**
  1. Code writes to **Neon (`prisma`)** first. Job, paper, exam-update, and mock-test write paths also insert a `PENDING` `SyncOutbox` row (`entityType: 'SOURCE' | 'EXAM_PAPER' | 'RECRUITMENT_UPDATE' | 'MOCK_TEST_SET' | 'MOCK_TEST_ATTEMPT'`, `entityId`) inside the **same Neon transaction**, independent of Redis.
  2. After commit, `publishPendingOutbox` / `publishPendingSourceOutbox` (`src/lib/sync-outbox.ts`) / `publishConfirmedSyncEvents` (`src/lib/sync-queue.ts`) publishes deduplicated `{ entityType, entityId }` events onto the Redis Stream **`hodivo:sync:v1`** and marks only explicitly Redis-confirmed selected outbox rows as `SENT` (leaving unconfirmed entries `PENDING` for on-demand retry, with zero scheduled Neon polling).
  3. **`sync-worker`** (`src/worker/sync-worker.ts`) blocks on `XREADGROUP` (zero polling against Neon), fetches the updated row(s) from Neon, upserts/deletes them in `slave-db` (`syncSource`, `syncExamPaper`, `syncRecruitmentUpdate`, `syncMockTestSet`), and notifies Next.js (`/api/revalidate-jobs`) for ISR + IndexNow updates.
  4. Postgres triggers in `slave-db` automatically bump `JobsListingRevision`, `TypingCacheRevision`, and `TypingAttemptCacheRevision` so affected Redis keys refresh without wiping unrelated cache entries.

---

### Mock-test attempt rollout

1. Confirm that the API and sync worker have a separate `SLAVE_DATABASE_URL`. Deploy the sync worker with `MOCK_TEST_ATTEMPT` support first.
2. Run `pnpm exec tsx scripts/backfill-mock-test-attempts.ts` with the production primary and replica connections in the environment. The command is idempotent and reports only a processed count.
3. Deploy the API with Neon outbox writes and replica attempt reads. Rerun the backfill to cover attempts written by the old API during the rollout. Deploy the frontend to expose the history page.
4. Verify that a new attempt, an answer saved before submission, and a finalized result are visible to the same account on a second device. If Redis publishing fails, pending events can be republished through the existing `POST /api/admin/sync/retry` endpoint.

For rollback, restore the prior frontend and an API revision with attempt resume on Neon. Keep the updated worker running until it has drained attempt events. The primary attempt records remain in Neon.

## 2. Docker Compose Services (`docker-compose.yml`)

| Service        | Container             | Role                                                                                                   | Port (default)           |
| :------------- | :-------------------- | :----------------------------------------------------------------------------------------------------- | :----------------------- |
| `slave-db`     | `hodivo-slave-db`     | `postgres:18-alpine` read-copy (`aptus_slave`, persistent volume `slave_db_data`)                      | `5432` (`POSTGRES_PORT`) |
| `redis-public` | `hodivo-redis-public` | `redis:7-alpine` with AOF persistence (`redis_public_data`) for caches + `hodivo:sync:v1`              | `6379` (`REDIS_PORT`)    |
| `aptus-api`    | `hodivo-api`          | Fastify API (`deployment/api.Dockerfile`) reading from `slave-db` + `redis-public`                     | `8080` (`API_PORT`)      |
| `sync-worker`  | `hodivo-sync-worker`  | Same `deployment/api.Dockerfile` image running `src/worker/sync-worker.ts` (HTTP healthcheck disabled) | —                        |

### Key Environment Variables

- `DATABASE_URL`: Neon Master (writes, auth/users, review pipeline).
- `SLAVE_DATABASE_URL`: `postgresql://aptus:aptus@slave-db:5432/aptus_slave` (in Docker) or `postgresql://aptus:aptus@localhost:5432/aptus_slave` (host).
- `JOBS_REDIS_URL` / `TYPING_REDIS_URL` / `SYNC_REDIS_URL`: `redis://redis-public:6379`. _(Tip: set `SYNC_REDIS_URL=redis://redis-public:6379/1` if you want the sync stream isolated in Redis DB 1.)_

---

## 3. Logs & Monitoring

```sh
# Container health & status
docker compose ps

# Follow sync-worker logs (should show "sync-worker listening on hodivo:sync:v1")
docker logs -f hodivo-sync-worker

# Follow API logs
docker logs -f hodivo-api

# Inspect Redis Stream lag & pending messages
docker exec hodivo-redis-public redis-cli XINFO GROUPS hodivo:sync:v1
docker exec hodivo-redis-public redis-cli XLEN hodivo:sync:v1

# Inspect cached keys
docker exec hodivo-redis-public redis-cli KEYS "hodivo:*"
```

---

## 4. Operations & Maintenance

### Production sync-worker rollout

On 17 December 2026, a worker tag pointed to an image whose default command
started `src/server.ts`. Coolify replaced the old consumer and reported a healthy
container because the API answered `/health`. Redis events accumulated while the
replica stopped receiving updates.

1. Build a dedicated `hodivo-sync-worker` image from the same reviewed revision
   as the API. When deriving it from the API image, set the worker command
   explicitly and disable the inherited HTTP health check:

   ```dockerfile
   HEALTHCHECK NONE
   CMD ["node", "--dns-result-order=ipv4first", "--no-network-family-autoselection", "--import", "tsx", "src/worker/sync-worker.ts"]
   ```

2. Before asking Coolify to replace the worker, inspect the exact candidate tag
   with `docker image inspect --format '{{json .Config.Cmd}}' "$WORKER_IMAGE"`.
   Require `src/worker/sync-worker.ts` and check Coolify for command or HTTP
   health-check overrides. Record the previous known-good worker tag for rollback.
3. After rollout, use `docker inspect --format '{{.Path}} {{json .Args}}' "$WORKER_CONTAINER"`
   to check the effective startup command. Confirm the worker logs
   `sync-worker listening on hodivo:sync:v1` and check `XINFO GROUPS hodivo:sync:v1`
   on the configured sync Redis. Verify the `hodivo-sync-workers` group clears
   pending and unread work when traffic settles. Check a public read from the
   replica before calling the rollout complete.
4. If the replacement starts the wrong command or repeatedly fails to consume
   events, redeploy the recorded worker tag and repeat the process and Redis
   checks. Leave stream entries and consumer-group state intact so the worker
   can reclaim pending events.

### Manual Full Catch-Up (`--backfill`)

Run after manual DB/SQL edits on Neon or if Redis was unreachable during a write:

```sh
SLAVE_DATABASE_URL=postgresql://aptus:aptus@localhost:5432/aptus_slave \
  node --import tsx --no-network-family-autoselection --env-file=.env src/worker/sync-worker.ts --backfill
```

### On-Demand Outbox Retry (`POST /api/admin/sync/retry`)

When Redis was unavailable during writes, recover pending `SyncOutbox` rows over authenticated HTTP without SSH or Neon polling:

```sh
curl -X POST https://<api-host>/api/admin/sync/retry \
  -H "Authorization: Bearer $INGEST_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"limit": 100}'
```

### Importing Researched Jobs

1. **Zero-SSH HTTP batch mode (`POST /api/admin/import-jobs`)** — recommended for 10 to 2,000+ researched jobs using bounded client batches (`--batch-size`, default `100`, max `500` per request) and deterministic `Idempotency-Key` retries. Include `targetSlug` or `targetPostId` on a post entry to patch an existing job directly without ambiguous notice matching; see [PRODUCTION_IMPORT.md](PRODUCTION_IMPORT.md) for the full Jobs, Exam Updates, and Papers (`--precompressed`) workflow:

```sh
node --import tsx --no-network-family-autoselection --env-file=.env scripts/import-researched-jobs.mjs <jobs.json> --http https://<api-host> --batch-size 100
```

2. **Direct DB mode** — requires `--import tsx` so the script loads `src/lib/sync-outbox.ts` / `src/lib/sync-queue.ts`, writes `SyncOutbox`, and queues `slave-db` sync automatically:

```sh
node --import tsx --no-network-family-autoselection --env-file=.env scripts/import-researched-jobs.mjs <jobs.json>
```

### Adding a New Prisma Field / Migration

1. Apply Prisma migrations to **both** databases:
   - Neon (`DATABASE_URL`): `npx prisma migrate deploy --config prisma7.config.ts`
   - `slave-db` (`SLAVE_DATABASE_URL`): `DATABASE_URL="$SLAVE_DATABASE_URL" npx prisma migrate deploy --config prisma7.config.ts`
2. Rebuild `aptus-api` and `sync-worker` so the updated Prisma client is bundled.
3. If an API response payload changed, bump the cache version prefix (e.g., `v2` → `v3` in `src/lib/public-jobs-cache.ts`) or delete `hodivo:jobs:*` keys. **Avoid `FLUSHDB` on DB 0** while sharing DB 0 with `hodivo:sync:v1` (`sync-worker` self-heals `NOGROUP` automatically, but `FLUSHDB` drops queued events).

---

## 5. Notification Fanout Worker & Retention

Notifications sync from Neon through `sync-worker` and execute **exclusively on `slave-db` (`SLAVE_DATABASE_URL`)**:

- **Handoff via `sync-worker`**: Manual imports record `NotificationOutboxEvent` and `SyncOutbox` atomically on Neon (`DATABASE_URL`). `sync-worker` flushes any `USER_JOB_TRACKING` (`SavedJob`/`AppliedJob`) mutations committed up to the event timestamp, copies the content + `NotificationOutboxEvent` + `LocalSyncCheckpoint` in the **same local `slave-db` transaction**, marks `transferredToSlaveAt` on Neon, and dispatches the event ID to `hodivo:notifications:v1` only after the local transaction commits.
- **Zero Neon dependency in notification runtime**: `notification-fanout-worker` (`src/worker/notification-fanout-worker.ts`, group `hodivo-notification-fanout`) and `cleanup:notifications` connect **only** to `SLAVE_DATABASE_URL` (startup fails if `SLAVE_DATABASE_URL` is missing or matches `DATABASE_URL`, or if `NOTIFICATIONS_PILOT_ENABLED=true` with an empty `NOTIFICATIONS_PILOT_USER_IDS`). All event lookup, recovery, recipient readiness (`LocalSyncCheckpoint`), matching, delivery creation, and retries run locally on `slave-db`, including while idle.
- **Bootstrap `slave-db` before enabling the pilot**:

```sh
pnpm backfill:notifications-slave
```

- **Start the fanout worker** (using the existing `api.Dockerfile` / Node image):

```sh
pnpm worker:notifications
```

- **30-day local retention & Neon handoff retirement**:
  - `cleanup:notifications` (local `SLAVE_DATABASE_URL` only): deletes local `NotificationDelivery` and `NotificationOutboxEvent` rows older than 30 days from `createdAt` regardless of event/delivery status in bounded batches, without touching `Post`, `ExamPaper`, or `RecruitmentUpdate`.
  - `cleanup:notifications-neon` (Neon `DATABASE_URL`): retires transferred (`transferredToSlaveAt != null`) and expired (`>30 days`) `NotificationOutboxEvent` handoff rows from Neon in bounded batches so primary storage stays lean.

```sh
pnpm cleanup:notifications
pnpm cleanup:notifications-neon
```

- **Stage 3 run-once pilot send** (`SLAVE_DATABASE_URL` only; single delivery ID verified against `NOTIFICATION_TEST_EMAIL`):
  - Provider order: `Resend → Brevo → Mailtrap Live Sending`.
  - `NotificationDelivery.status = 'SENT'` records **provider acceptance** (`provider`, `providerMessageId`, `acceptedAt`, `sentAt`), which is distinct from inbox delivery.
  - `BREVO_DAILY_LIMIT` (optional) checks local `slave-db` accepted counts for today UTC; account-wide capacity across external senders is outside this pilot.
  - Ambiguous errors (timeouts, 5xx, unreadable responses) or crashes between acceptance and DB commit leave `reconciliationRequired = true` (`CLAIMED`) so a second run never blindly sends through another provider.

```sh
pnpm send:notification-pilot <deliveryId>
```

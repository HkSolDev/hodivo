# Task Note: Zero-SSH Job Ingestion & Redis Outage Recovery (Roadmap #3)

## Isolation & Provenance

- **Objective**: Import 10 to 2,000 researched jobs over authenticated HTTP, recover pending sync after a Redis outage over HTTP, and verify that jobs reach `hodivo-slave-db` with zero scheduled Neon polling.
- **Integration Base**: `origin/main` at `4379d322650eb2b788c2d2adb3048e2ae017d2ed` (PR #92 `fix/import-slug-and-published-at`).
- **Branch**: `codex/zero-ssh-job-ingestion`
- **Worktree**: `/Users/mrblackghost/Work/Projects/aptus-zero-ssh-job-ingestion`
- **Owned Paths**:
  - `prisma/schema.prisma`, `prisma/migrations/20261202160000_add_sync_outbox/migration.sql`, `prisma/migrations/20261202163000_add_import_job_batches/migration.sql`
  - `src/lib/sync-outbox.ts`, `src/lib/sync-queue.ts`
  - `src/lib/researched-jobs-validation.ts`, `src/lib/researched-jobs-importer.ts`
  - `src/routes/sync-retry.ts`, `src/routes/import-jobs.ts`, `src/app.ts`
  - `src/routes/autonomous-ingest.ts`, `src/routes/ingest.ts`, `src/lib/official-source-self-fill-service.ts`, `scripts/publish-extraction-candidate.ts`, `scripts/import-researched-jobs.mjs`
  - `scripts/sync-outbox.test.ts`, `scripts/import-jobs.test.ts`, `scripts/autonomous-ingest.test.ts`, `scripts/ingest.test.ts`, `scripts/publish-extraction-candidate.test.ts`, `scripts/helpers/redis-stream-test-server.ts`
  - `docs/agent-progress/zero-ssh-job-ingestion.md`

## Architectural Decisions & Measurements

1. **Append-only `SyncOutbox` rows**: Every job mutation inserts a `PENDING` `SyncOutbox` row (`entityType: 'SOURCE'`, `entityId: sourceId`) inside the same Neon transaction. Publishers select a bounded batch by `id`, group by `sourceId`, publish one `SOURCE` event per distinct `sourceId` to `hodivo:sync:v1`, and mark only confirmed selected `id`s as `SENT`. Concurrent edits insert new `PENDING` rows with distinct `id`s and are never masked.
2. **Bearer-token authorization**: `POST /api/admin/sync/retry` and `POST /api/admin/import-jobs` reuse `requireIngestToken(env)` (`Authorization: Bearer <INGEST_TOKEN>`).
3. **Zero scheduled Neon polling**: Publishing runs best-effort right after commit and on demand via `POST /api/admin/sync/retry`.
4. **2,000-job scaling decision (Stage 5)**:
   - **Measured locally** against disposable PostgreSQL 14 (`127.0.0.1:55432`):
     - 10 jobs: `6,043` bytes, `135 ms`
     - 50 jobs: `30,163` bytes, `81 ms`
     - 200 jobs: `122,213` bytes, `241 ms`
     - 2,000 jobs as a single JSON payload: `1,222,013` bytes (exceeds Fastify `bodyLimit: 1_048_576`; real-world bundles with syllabus/cutoffs are larger and remote Neon RTTs would exceed `requestTimeout: 30_000`)
     - 2,000 jobs in 10 bounded HTTP batches of 200 items: `3,354 ms` total (`241–435 ms` per request), `2,000` posts + `2,000` outbox rows committed.
   - **Chosen design**: **Bounded client batches** (`100–200` items per HTTP request, `MAX_IMPORT_ITEMS_PER_REQUEST = 500`, `bodyLimit: 1_048_576`) rather than `202 Accepted` background processing, avoiding background queues/Neon polling while fitting Fastify/proxy limits and giving immediate per-item results + idempotent chunk retries. `scripts/import-researched-jobs.mjs --http` implements this bounded chunked sender.

## Completed Stages

- **Stage 1**: `SyncOutbox` schema/migration + `recordSourceSyncOutbox` in `autonomous-ingest.ts`.
- **Stage 2**: `publishConfirmedSyncEvents`, `publishPendingSourceOutbox`, `POST /api/admin/sync/retry`, outage/uncertain-XADD/concurrent-edit/replay verification against `aptus_master_test` -> `aptus_slave_test` + `RedisStreamTestServer`.
- **Stage 3 & 4**: `ImportJobBatch`/`ImportJobItem` schema/migration, `src/lib/researched-jobs-validation.ts`, `src/lib/researched-jobs-importer.ts`, `POST /api/admin/import-jobs` with per-item transactions, identity preservation (`matchNotice`, `matchPostWithinNotice`), `Idempotency-Key` + `409 Conflict` on payload mismatch, partial completion resume, and concurrent same-key lease coordination.
- **Stage 5**: Measured 10/50/200/2,000 jobs; added `--http` bounded batch mode to `scripts/import-researched-jobs.mjs`; connected daily edit/ingest paths (`official-source-self-fill-service.ts`, `ingest.ts`, `publish-extraction-candidate.ts`, `import-researched-jobs.mjs`) to `SyncOutbox` while preserving existing callers and `tests/triangle-contract.test.ts` offline stub compatibility.

## Verification Status

- **Local checks**: `pnpm typecheck`, `pnpm lint`, `prettier --check`, `pnpm test:contracts` (12/12), ingest/outbox/sync/self-fill test suite, AFCAT 01/2027 notice-identity disposable-DB checks, and **real Redis (`redis:7-alpine`) outage + HTTP retry + `sync-worker` recovery check** against disposable PostgreSQL 14 master/slave databases all passed.
- **CI / Deployment**: Not run (local worktree only; no push, merge, or deployment).

## Unresolved Risks

- Remote Neon RTT and live `hodivo-redis-public` container remain unverified locally.
- Production Neon and `hodivo-slave-db` will both need the two new Prisma migrations (`20261202160000_add_sync_outbox` and `20261202163000_add_import_job_batches`) deployed before releasing this code.

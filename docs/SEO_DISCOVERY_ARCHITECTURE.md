# Hodivo SEO, Search Discovery & Automatic Indexing Architecture

## Permanent Engineering Policy

Every new valuable public Hodivo feature must be designed for organic search discovery from the start:

1. Register the route family in `lib/seo-registry.ts` with explicit `indexable`, `inSitemap`, `indexNowEligible`, and `googleIndexingApiEligible` flags.
2. Provide unique title, description, canonical URL (`https://hodivo.app/...`), Open Graph metadata, and valid schema.org JSON-LD where appropriate.
3. Ensure meaningful server-rendered HTML without requiring login or client-side interaction.
4. Wire publication/update hooks through `src/lib/notify-jobs-revalidation.ts` so Next.js ISR, `/sitemap.xml`, and IndexNow update automatically after commit.
5. **Google Indexing API restriction rule:** Only active `JobPosting` detail pages (`/jobs/[id]`) qualify for Google's Indexing API. Never add fake `JobPosting` markup to educational pages, and never exclude educational pages (mock tests, papers, exam updates, typing) from Google Search, `sitemap.xml`, or IndexNow.

## Architecture Overview

| Component                | File                                  | Responsibility                                                                                                                                                            |
| ------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Central SEO Registry     | `lib/seo-registry.ts`                 | Single source of truth for route indexability, sitemap, IndexNow, and Google Indexing API eligibility.                                                                    |
| Robots Policy            | `app/robots.ts`                       | Allows all public job & educational routes; disallows private/admin/API/demo paths; points to `https://hodivo.app/sitemap.xml`.                                           |
| XML Sitemap              | `app/sitemap.ts`                      | Publishes active jobs, job hubs, `/mock-tests` + exam hubs, `/papers` + exam hubs + paper pages, `/exam-updates`, `/typing`, and `/tools/prepare-file`.                   |
| IndexNow Key File        | `app/indexnow-key.txt/route.ts`       | Serves `INDEXNOW_KEY` at `https://hodivo.app/indexnow-key.txt` (`404` when unset).                                                                                        |
| IndexNow Client          | `src/lib/indexnow.ts`                 | Direct `POST https://api.indexnow.org/indexnow` with canonical host allowlist, private path filtering, deduplication, batching, and `429`/`5xx` retry with `Retry-After`. |
| Automatic Lifecycle Hook | `src/lib/notify-jobs-revalidation.ts` | Revalidates Next.js ISR + `/sitemap.xml` and dispatches IndexNow URLs automatically after job, paper, and mock-test mutations.                                            |
| Controlled Backfill CLI  | `scripts/submit-indexnow-backfill.ts` | Dry-run by default; `--execute` submits all eligible URLs from `https://hodivo.app/sitemap.xml` to IndexNow.                                                              |

### Sitemap failures and `lastmod` (28 December 2026)

**What was wrong.** A failed API call dropped its whole section, and `/sitemap.xml` still returned `200`. No page had a `lastmod`.

**What it does now.**

- A failed request, a malformed list or unusable pagination fails the whole sitemap (`500`), as the jobs fetch already did. Crawlers retry a `500`; they cannot tell that a `200` is missing pages.
- One invalid record is skipped, and an empty list is fine, so one bad slug cannot take the sitemap down.
- `lastmod` appears only where a stored date is trustworthy:

| Pages                          | Date used                 | Why                                                                                            |
| ------------------------------ | ------------------------- | ---------------------------------------------------------------------------------------------- |
| Paper details                  | `updatedAt`               | The importer writes nothing when a paper is unchanged.                                         |
| Exam update details            | `publishedAt`             | `updatedAt` also moves on re-import and replica sync. Later edits are therefore not reflected. |
| Corporate job details          | that city's `publishedAt` | Content is fixed at first save.                                                                |
| Government jobs and all others | none                      | `Post` has no modification date.                                                               |

**Known limit.** Corporate collection has a 10 second overall deadline (5 seconds per request). Passing it now fails the whole sitemap, so a much larger corporate catalogue needs a longer limit or a split sitemap.

**Tests.** `tests/sitemap-sections.test.ts`.

## Environment Variables

Set these in **primary frontend (`hodivo.app` — Cloud Run `hodivo-frontend-preview` & Vercel `hodivo-main` Production)**, **`aptus-api` (Coolify)**, and **`hodivo-sync-worker` (Coolify)** (keep `INDEXNOW_ENABLED=false` on Vercel Preview/Development, Coolify fallback `aptus-frontend`, and non-production API previews):

- `INDEXNOW_KEY`: 8–128 character alphanumeric/hyphen key (e.g. `openssl rand -hex 16`). Public by design; must match across frontend, API, and worker so `https://hodivo.app/indexnow-key.txt` matches every IndexNow payload.
- `INDEXNOW_ENABLED`: Set to `true` **after** deploying and verifying `https://hodivo.app/indexnow-key.txt` returns `200` (defaults to skipped in test/preview or when unset).
- `SITE_URL`: `https://hodivo.app`
- `FRONTEND_REVALIDATE_URL` & `INGEST_TOKEN`: Must remain set on `aptus-api` and `hodivo-sync-worker` so `sync-worker.ts` can trigger `/api/revalidate-jobs` + IndexNow.

## Post-Deployment Verification & Backfill Sequence

Run in this exact order after deploying frontend, `aptus-api`, and `hodivo-sync-worker`:

```bash
# 1. Verify robots.txt, sitemap.xml, public mock-test HTML, and IndexNow key file
curl -i https://hodivo.app/indexnow-key.txt
curl -s https://hodivo.app/robots.txt
curl -s https://hodivo.app/sitemap.xml | grep -E "mock-tests|papers|exam-updates" | head -n 20
curl -s https://hodivo.app/mock-tests/ssc-cgl/2022-tier-2-paper-1-2023-03-02 | grep -o "<title>.*</title>"

# 2. Enable INDEXNOW_ENABLED=true on API + worker, then test one live API update/import
#    and confirm sync-worker logs + /sitemap.xml update + IndexNow 200/202 acceptance.

# 3. Dry-run historical IndexNow backfill (safe, no network POST)
pnpm exec tsx scripts/submit-indexnow-backfill.ts

# 4. Execute one-time live IndexNow backfill (only after steps 1 & 2 pass)
INDEXNOW_ENABLED=true INDEXNOW_KEY="<your-key>" pnpm exec tsx scripts/submit-indexnow-backfill.ts --execute
```

## What an admin publication request triggers

The admin HTTP request writes the changed public data and its outbox event to Neon. The worker consumes the Redis event, applies the data to the local read database, and requests Next.js cache and sitemap revalidation. After a successful revalidation response, the notifier submits the configured, eligible URLs for that change to IndexNow when enabled in production. Normal page visits do not trigger submission.

The sitemap lists discoverable URLs. The publish hook submits targeted URLs, such as a mock-test exam hub. Set pages need sign-in, so they are never submitted. It does not resubmit every URL discovered in the sitemap, such as every related mock-test section or topic. The backfill command submits eligible sitemap URLs explicitly.

The public `/advertise` guide is discoverable through the site footer,
`/llms.txt`, and the sitemap. It is eligible for IndexNow through the sitemap
backfill. The creative editor and My Ads account pages remain noindex and are
excluded from the sitemap and IndexNow.

An IndexNow success response confirms submission was accepted. Crawl and indexing decisions remain with the search engines. Verify actual indexing in Google Search Console or Bing Webmaster Tools. Google discovers general public content through sitemaps and links. Google Indexing API eligibility for active job postings is a separate policy.

Private mock-test attempts copy to the replica for signed-in history and resume. Attempt events do not revalidate public pages or submit URLs to IndexNow. See [Slave DB Read Split & Event-Driven Sync](SLAVE_DB_AND_SYNC.md).

## Stage 2 & Stage 3 — Durable Event Coverage, Slave-DB Sync & Individual Mock-Test Discovery

### Durable Event-Driven Lifecycle (Actual Implementation)

1. **Jobs (`SOURCE`)**: Admin/ingest writes commit `Post` + `SyncOutbox(SOURCE)` atomically → Redis Stream (`hodivo:sync:v1`) → `src/worker/sync-worker.ts` (`syncSource` to `slave-db`) → `notifyJobsRevalidated` → Next.js ISR (`/jobs`, `/jobs/[id]`, `/sitemap.xml`) → `submitIndexNowUrls`.
2. **Previous-Year Papers (`EXAM_PAPER`)**: `src/lib/exam-papers-importer.ts` commits `ExamPaper` + `SyncOutbox(EXAM_PAPER)` atomically → `sync-worker.ts` (`syncExamPaper` to `slave-db`) → `notifyPapersRevalidated` → Next.js ISR (`/papers`, `/papers/[examKey]`, `/papers/[examKey]/[slug]`, `/sitemap.xml`) → `submitIndexNowUrls`.
3. **Exam Updates — Results, Admit Cards, Answer Keys, City Slips, Cutoffs (`RECRUITMENT_UPDATE`)**: `src/lib/exam-update-importer.ts` commits `RecruitmentUpdate` + `SyncOutbox(RECRUITMENT_UPDATE)` atomically → `sync-worker.ts` (`syncRecruitmentUpdate` to `slave-db`, preserving deleted slug before deletion) → `notifyExamUpdatesRevalidated` + linked `notifyJobsRevalidated` → Next.js ISR (`/exam-updates`, `/exam-updates/[slug]`, `/sitemap.xml`) → `submitIndexNowUrls`.
4. **Mock Tests (`MOCK_TEST_SET`)**: `upsertRuleBoundMockTestSet` (`src/lib/mock-test-importer.ts`) records `SyncOutbox(MOCK_TEST_SET)` atomically inside the Neon transaction (`recordMockTestSetSyncOutbox` in `src/lib/sync-outbox.ts`) → `src/routes/import-mock-tests.ts` publishes pending `MOCK_TEST_SET` outbox rows (`publishPendingOutbox`) → `sync-worker.ts` (`syncMockTestSet` copying `ExamRuleVersion`, `MockQuestion`s, and `MockTestSet` to `slave-db`) → `notifyMockTestsRevalidated(env, { examKey, setSlug })` → Next.js ISR (`/mock-tests`, `/mock-tests/[examKey]`, `/mock-tests/[examKey]/[setSlug]`, `/sitemap.xml`) → `submitIndexNowUrls`.
5. **Read-Split Guarantee**: Public mock-test GET routes read from `SLAVE_DATABASE_URL` (`prismaRead` passed as `readDatabase` in `src/app.ts`), not Neon (`prisma`).
6. **Production-Only IndexNow Dispatch**: `submitIndexNowUrls` (`src/lib/indexnow.ts`) skips when `NODE_ENV !== 'production'` or `INDEXNOW_ENABLED !== 'true'`, enforces the `https://hodivo.app` allowlist and `keyLocation: https://hodivo.app/indexnow-key.txt`, and retries `429` (`Retry-After`) / `5xx` responses up to 3 attempts. `deployment/frontend.Dockerfile` copies `lib/seo-registry.ts` and `src/lib/indexnow.ts` into the frontend build image.

### Individual Mock-Test Public Discovery vs Private Execution

- `/mock-tests/[examKey]/[setSlug]` renders a **public, server-rendered landing page** for anonymous visitors and search crawlers (exam name, title, year, stage, question count, duration, marking scheme, sections, key topics, `BreadcrumbList` + `LearningResource` JSON-LD, and links to `/mock-tests/[examKey]` and `/papers/[examKey]`).
- `evaluateMockTestSetEligibility()` in `lib/seo-registry.ts` is the single source of truth shared by `generateMetadata` and `app/sitemap.ts`: every set page asks for sign-in, so all sets are `noindex, follow` and left out of `/sitemap.xml`. `/mock-tests` and `/mock-tests/[examKey]` stay indexed.
- Interactive test execution (`MockTestPractice`), attempts, and personal reviews remain **session-gated** behind authentication, and deep session subpaths (`/mock-tests/[examKey]/[setSlug]/...`) are blocked from IndexNow and indexing.

### Mandatory Engineering Rule for Future Public Features

1. **API-First Data Ingestion & Indexing:** Whenever adding or updating public data (jobs, exam updates, previous-year papers, mock tests), always use the backend/admin HTTP APIs (`/api/internal/ingest`, `/api/admin/import-mock-tests`, etc.) rather than bypassing the API with direct DB writes. Routing writes through the API ensures `SyncOutbox` → `sync-worker.ts` → `slave-db` → `notify*Revalidated` (Next.js ISR + `/sitemap.xml`) → `submitIndexNowUrls` is triggered by supported publish and update paths. See the retry limits below.
2. Every new public content feature MUST explicitly declare in `lib/seo-registry.ts`:
   - Canonical URL & metadata (`generateMetadata`)
   - Indexability policy (`indexable`, `inSitemap`, `indexNowEligible`, `googleIndexingApiEligible`)
   - Sitemap participation (`app/sitemap.ts`)
   - Durable revalidation + IndexNow trigger (`src/lib/notify-jobs-revalidation.ts` / `SyncOutbox`)
   - Contextual internal links to related exams, papers, jobs, and mock tests.

### Known Non-Critical Limitations (Acceptable at Current Scale)

- **Inline revalidation/IndexNow retries only:** After `sync-worker.ts` applies a `SyncOutbox` event to `slave-db`, Next.js revalidation retries twice and `submitIndexNowUrls` retries `429`/`5xx` responses up to 3 times inline; there is no separate persistent IndexNow retry queue table. Any missed submission can be recovered cleanly with `scripts/submit-indexnow-backfill.ts --execute`.
- **Outbox stream handoff on temporary Redis outage:** If Redis is unreachable during `publishPendingOutbox()`, `SyncOutbox` rows stay `PENDING` in Neon (zero data loss) until a subsequent publish/outbox sweep runs, rather than running an aggressive polling loop.
- **`sync-worker --backfill` mock-test scope:** `runBackfill()` (`src/worker/sync-worker.ts`) reconciles `SOURCE`, `EXAM_PAPER`, `RECRUITMENT_UPDATE`, typing, and user job tracking, whereas `MockTestSet` relies on `MOCK_TEST_SET` outbox events or `POST /api/admin/import-mock-tests`.
- **Deferred automation:** A scheduled outbox/IndexNow reconciliation cron and Search Console API reporting dashboard are deferred until post-deployment Search Console & IndexNow data confirms a need.

## Exam update freshness

The default `GET /api/exam-updates` feed shows published notices less than 30 days old, using the official publication date and falling back to Hodivo's publication date. This keeps the feed current while preserving existing links and recruitment history.

Published detail pages and related recruitment links remain available at any age. The sitemap requests `includeArchived=true` on the list endpoint to include older published notices. The cutoff runs on reads. Database cleanup and retention scheduling are deferred.

## Initial Production Rollout Record (2026-12-17)

- **Merged PR:** [#123](https://github.com/HkSolDev/hodivo/pull/123) (`3921775ac70de1ad07d4633b35b1ce3ff70b3237`, followed by sitemap mock-test key fix `6f7ebed493e20667a59d80028472c482b67128ad` after dry-run audit caught `sourcePapers`/`sections`/`topics` vs `paperSets`/`sectionSets`/`topicSets` in `app/sitemap.ts`).
- **Live Services & Versions:**
  - **Primary Frontend (`https://hodivo.app`):** Google Cloud Run `hodivo-frontend-preview` (`asia-south1`, revision `hodivo-frontend-preview-00010-8b9`, image `hodivo-frontend:6f7ebed`), with `INDEXNOW_KEY`, `INDEXNOW_ENABLED=true`, `INGEST_TOKEN`, and `SITE_URL=https://hodivo.app`.
  - **Mirror Frontend:** Vercel `hodivo-main` Production on `6f7ebed` (`INDEXNOW_ENABLED=true`, `INDEXNOW_KEY`, `INGEST_TOKEN`); Preview and Development explicitly `INDEXNOW_ENABLED=false`. Coolify fallback `aptus-frontend` kept at `INDEXNOW_ENABLED=false`.
  - **Backend API & Sync Worker (`akash9568`):** Coolify `aptus-api` (`3921775ac70de1ad07d4633b35b1ce3ff70b3237`) and `hodivo-sync-worker` (`3921775ac70de1ad07d4633b35b1ce3ff70b3237`), both configured with `INDEXNOW_KEY`, `INDEXNOW_ENABLED=true` (production only; preview `false`), `SITE_URL=https://hodivo.app`, and `FRONTEND_REVALIDATE_URL=https://hodivo.app/api/revalidate-jobs`.
- **Live Endpoint & End-to-End Publish Checks:**
  - `https://hodivo.app/indexnow-key.txt` verified `HTTP 200` matching the configured key across Cloud Run, Vercel, and `hodivo.app`.
  - `https://api.hodivo.app/api/mock-tests` returned catalogue entries across `ssc-cgl` (9/1134), `upsc-epfo` (3/360), `gate-ee` (4/87), `ssc-gd` (1/75), and newly published `rrb-ntpc-graduate` (1/98). The catalogue response alone did not establish which database the API queried. Public mock-test routing was corrected separately in `3e3c48b`.
  - Live publication test (`POST https://api.hodivo.app/api/admin/import-mock-tests` for `rrb-ntpc-graduate-2025-cbt1-shift1`) recorded `SyncOutbox(MOCK_TEST_SET)` `SENT`, updated `hodivo-slave-db`, returned `HTTP 200` on `https://hodivo.app/mock-tests/rrb-ntpc-graduate/2025-cbt1-16mar-9am` and `POST /api/revalidate-jobs`, appeared in `/sitemap.xml`, and received IndexNow `HTTP 202` acknowledgement.
- **Sitemap & Historical IndexNow Backfill Counts (`https://hodivo.app/sitemap.xml`):**
  - Total eligible URLs: **634** (`0` rejected) — `/jobs`: 225, `/papers`: 194, `/mock-tests`: 140 (6 hubs, 18 papers, 27 sections, 89 topics), `/exam-updates`: 68, `/typing`: 2, `/tools`: 1, static pages (`/`, `/how-it-works`, `/privacy`, `/terms`): 4.
  - Controlled `--execute` backfill result: `status: "accepted"`, `submittedCount: 634`, `rejectedCount: 0`, `httpStatus: 200`.
- **Remaining Manual Check:** DNS `google-site-verification` TXT is present for `hodivo.app`, and `/sitemap.xml` is declared in `/robots.txt`; confirm sitemap fetch status inside Google Search Console and Bing Webmaster Tools web UIs (API credentials are not stored locally, and `/BingSiteAuth.xml` returns `404`).

## Job lastmod and site structured data

**Why.** Government job URLs in the sitemap had no `lastmod`, so search engines
could not tell which jobs had changed. The home page and exam update pages did
not say in machine-readable form who publishes them or what the page is.

| Surface                                      | Source                                      | Why this choice                                                                           |
| -------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /api/jobs` items, field `lastUpdatedAt` | `reviewedAt`, else `publishedAt`, else null | Dates the database already holds; no schema change                                        |
| Sitemap `/jobs/<slug>` `lastmod`             | `lastUpdatedAt`; omitted when missing       | A wrong date makes crawlers ignore `lastmod`. `/jobs/closed` and hubs have no single date |
| Home page JSON-LD                            | `Organization`, `WebSite`                   | Names the site and its own social accounts                                                |
| Exam update page JSON-LD                     | `Article`, no `dateModified`                | `updatedAt` also moves on re-imports and replica sync                                     |

A re-import counts as a review, so it moves `lastUpdatedAt` even if no text changed.

**Not changed, and why.**

- Government `JobPosting` already existed. It needs the official posted date and a
  location. On 2026-12-29, 48 of 459 open jobs had no posted date and 5 more had
  no location. The day Hodivo added a job is not used: Google would read it as
  the day the job was posted. Fill the real date from the official notice.
- Corporate job pages already had `lastmod` and `JobPosting`.

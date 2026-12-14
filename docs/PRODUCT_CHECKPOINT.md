# Aptus product checkpoint

## 14 December 2026 (IST) · Notifications pipeline (`feat/notification-outbox-stage1`)

| Stage | Status | What changed |
| --- | --- | --- |
| Stage 1B | Committed (`28bdb2e`) | Polymorphic `NotificationOutboxEvent` recorded atomically on Neon for `JOB_PUBLISHED`, `PAPER_PUBLISHED`, `ANSWER_KEY_PUBLISHED`, `ADMIT_CARD_PUBLISHED`, `RESULT_PUBLISHED`, and `CITY_DETAILS_PUBLISHED`. |
| Stage 2 | Committed (`724df06`) | `sync-worker` copies content + `NotificationOutboxEvent` + `LocalSyncCheckpoint` (`RepeatableRead` snapshots, exact `SyncOutbox` ID acks, `XAUTOCLAIM` recovery, `backfill:notifications-slave`) to `SLAVE_DATABASE_URL`. `notification-fanout-worker` (`hodivo:notifications:v1`) and `cleanup:notifications` (30-day retention) run strictly on `SLAVE_DATABASE_URL`; `cleanup:notifications-neon` retires Neon handoff rows. |
| Stage 3 Pilot | Local tree (uncommitted) | Run-once pilot (`pnpm send:notification-pilot <deliveryId>`) on `SLAVE_DATABASE_URL` using `Resend → Brevo → Mailtrap Live Sending`. Adds `NotificationDelivery` receipt columns (`provider`, `providerMessageId`, `acceptedAt`, `reconciliationRequired`) and `NotificationDeliveryAttempt`. `SENT` records provider acceptance; ambiguous outcomes and post-accept crashes lock `CLAIMED` + `reconciliationRequired = true`. |

### Stage 1B–3 verification and pending steps

- **Verified locally:** `prisma validate`, `tsc --noEmit`, `tsc -p tsconfig.web.json --noEmit`, focused ESLint, and ephemeral PostgreSQL + `RedisStreamTestServer` suites (`notification-provider.test.ts`, `notification-fanout-database.test.ts`, `notification-outbox-database.test.ts`, `sync-worker.test.ts`, `sync-outbox.test.ts`, `sync-exam-paper.test.ts`, `import-jobs.test.ts`, `legacy-ingest-regression.test.ts`, `exam-updates-api.test.ts`).
- **Pending before enabling continuous sending:** Apply Prisma migrations to `slave-db` (and Neon), run the first live `pnpm send:notification-pilot <deliveryId>` send to `NOTIFICATION_TEST_EMAIL`, and verify the provider receipt + `NotificationDelivery`/`NotificationDeliveryAttempt` rows.

## 13 December 2026 (IST) · Hodivo engineering handoff

| PR                                                  | Status at handoff | What changed                                                                                                                                                                                                |
| --------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#110](https://github.com/HkSolDev/hodivo/pull/110) | Merged `09ffe14`  | Papers discovery and exam-level Year and Paper/Shift filters. Related recruitment notices on exam-update pages.                                                                                             |
| [#111](https://github.com/HkSolDev/hodivo/pull/111) | Merged `96d2c93`  | Privacy and Terms sitemap coverage and detail-page polish.                                                                                                                                                  |
| [#112](https://github.com/HkSolDev/hodivo/pull/112) | Merged `9140a2b`  | Applied Jobs schema and API, atomic Saved → Applied transition, Google sign-in resume and guest Apply, My Jobs lists and skeletons, qualification and prep-video polish, and relevant earlier exam notices. |
| [#113](https://github.com/HkSolDev/hodivo/pull/113) | Merged `c1e7ac3`  | Use Read more / Show less for long single-role qualifications with or without semicolons. Keep separate role previews for combined listings.                                                                |
| [#114](https://github.com/HkSolDev/hodivo/pull/114) | Merged `6891466`  | Add the visible A–Z control and letter grouping on the main Papers catalogue. Keep filters inside individual exams.                                                                                         |
| [#115](https://github.com/HkSolDev/hodivo/pull/115) | Merged `ce11393`  | Recognize Coast Guard Assistant Commandant and offer a targeted Amazon search for CGCAT books. The link is a search, with no specific edition verified on Amazon.                                           |
| [#116](https://github.com/HkSolDev/hodivo/pull/116) | Merged `c8e8bde`  | Cache individual public job pages with one-hour ISR. Keep query-driven hubs dynamic behind their original URLs. Patch Next.js 16.4.6 to send a single Location header on uncached legacy-ID redirects.      |

### Verification and outstanding checks

- **Public job cache:** Before #116, five signed-out requests to the same production job returned `MISS` and `private, no-store`. The patched local production build returned `MISS → HIT` for the canonical job, a single valid `308` redirect on both cache miss and hit for its legacy ID, and distinct results for graduate hub pages 2 and 3. All 52 focused tests passed. The full CI rerun and production deployment remain to be verified.
- **Cache freshness:** Keep the one-hour interval until the normal job-edit flow invalidates the canonical slug page. Several callers still send a database ID to revalidation. After deployment, check Vercel cache headers and measure function invocations and Active CPU for `/jobs/[id]`.
- **My Jobs:** Disposable PostgreSQL verified the additive migration, Saved → Applied, repeat clicks, and cascade deletion. Browser fixtures verified the Google return and workspace states. Live OAuth and production database rollout were not verified in this session. Keep account data private. Alerts and delivery remain future work.
- **Exam notices:** The local IBPS SPL-XVI interview notice linked to its earlier mains result. The earlier same-stage admit-card case on a result page is covered by tests because the local dataset lacked a matching pair.

Earlier checkpoints below are historical.

<!-- aptus-checkpoint-2026-10-24 -->

**Current checkpoint — 24 October 2026:** [Production, worker results and review-system next steps](PRODUCTION_REVIEW_CHECKPOINT_2026-10-24.md). Frontend `d577942`, backend/worker `94ccc9d` deployed. Worker saves drafts but has published zero new jobs in the observed runs. Earlier snapshots below are historical.

Updated: 3 October 2026

Purpose: keep the project moving in order. New ideas go into the later stages;
they do not change the active stage by default.

## Product goal

Aptus lets anyone browse saved government-job notifications without signing in.
Someone can optionally create an account and enter a profile to see which
stored notifications fit their details. Someone preparing for an exam such as
SSC should also be able to discover other exams whose preparation overlaps.
Eligibility and preparation overlap are separate facts: related does not mean
eligible.

## Current checkpoint

The offline pipeline fetches notifications, sends their text for structured
extraction, validates the results, and stores posts in PostgreSQL. Public pages
now list stored posts and open a detail page. The current local database has
14 saved posts; browser checks showed pages of 6, 6, and 2.

The profile match endpoint still loads every post and filters the results in
application code. Profiles are not protected by real account authentication
yet. This is not finished account-based personalization.

## Work order

### 1. Accounts and profile privacy — next stage

Decide the sign-in method, then add server-verified sessions, logout, profile
ownership checks, and safe cookie/CSRF handling. Keep public job browsing
available when signed out. A browser-stored profile ID is not proof of identity.

**Done when:** a signed-out visitor can browse but cannot save, read, or update
a private profile; a signed-in user can manage only their own profile; logout
invalidates the session; authentication and ownership failures have tests.

### 2. Reliable, paginated profile matching

Use the authenticated profile. Keep eligibility checks deterministic and show
uncertain/incomplete requirements as manual checks. Return results in pages,
ordered newest first, and continue past newer non-matches to find older matches
when needed. Do not load every post into TypeScript and slice it afterward.

**Done when:** tests cover eligible, ineligible, and manual-check jobs across
multiple pages, including a newer non-match followed by an older match. The
ordering and meaning of “newest” are explicitly defined using stored data.

### 3. Exam focus and related opportunities

Represent the exam/recruiting area and preparation-topic overlap as explicit
job metadata. Start with a small, reviewable set of manually curated tags and
examples. Show the selected exam's jobs separately from related exams. Keep
eligibility status visible independently in both groups.

**Done when:** a small fixture set demonstrates why each related exam appears,
unrelated exams stay out, and a related job is not mislabeled as eligible.

### 4. Search, then optional LLM query understanding

Begin with ordinary database search over job title, exam, and recruiting-body
fields. Add natural-language understanding only after the exam/tag vocabulary
and search behavior are useful without it. If an LLM is added, its job is to
map a query to a small validated set of known filters/tags. PostgreSQL retrieves
the jobs; deterministic code evaluates eligibility. The model must not invent
jobs, decide eligibility, or decide which exams are related without recorded
metadata.

**Done when:** the same normalized query returns the same stored-job search
behavior; invalid or uncertain LLM output falls back to clarification or basic
search, never a fabricated match.

### 5. Small real-user trial

Have a few people browse without signing in, then optionally create a profile
and check matches. Record concrete errors and confusing results without
collecting sensitive applicant information unless there is a clear purpose
and the user has agreed.

## Parked ideas

- Book recommendations: revisit after exam overlap is working and validated.
- Do not add notifications, broad scraping, or an autonomous AI agent as part
  of the current stages.
- Schema/migration backlog: `AutomatedNoticeRecord.updatedAt` has a pre-existing
  `prisma migrate diff` drift (`DEFAULT CURRENT_TIMESTAMP` in migration vs
  `@updatedAt` in `prisma/schema.prisma`); align in a dedicated cleanup migration.

## Working rule

Work on one stage at a time. A new idea goes under “Parked ideas” or into the
stage it belongs to. Finish that stage's small task and its success check before
starting the next one. Update this checkpoint when evidence changes the order.

The immediate next discussion is the sign-in/session design and its access
rules. Do not start an LLM job-search feature before authentication, profile
ownership, and explicit exam metadata have a working foundation.

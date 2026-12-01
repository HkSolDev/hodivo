# Step 3B Verification Note — Official Source Lookup (`fix/job-dedup-and-redirects`)

- **Branch / Base SHA:** `fix/job-dedup-and-redirects` at `458b45c`
- **Date:** 2026-12-01
- **Scope:** Fixture-tested with fake adapters. Live provider selection, retry scheduling, database writes, schema changes, and production rollout remain paused for Step 3C.

## Verification Commands & Results

1. **Focused test suites (4 files):**
   ```bash
   node --import tsx --test scripts/post-identity-matcher.test.ts scripts/notice-identity-matcher.test.ts scripts/official-source-verifier.test.ts scripts/official-source-lookup.test.ts
   ```
   - **Result:** `59/59` passed (`0` failed):
     - `post-identity-matcher.test.ts`: 10/10
     - `notice-identity-matcher.test.ts`: 16/16
     - `official-source-verifier.test.ts`: 16/16
     - `official-source-lookup.test.ts`: 17/17 (includes IBPS portal fixture replay tests `12a`, `12b`, `12c`)

## IBPS Portal Fixture Replay (No Live Provider / No DB Writes)

- **Source modeled:** `https://ibpsreg.ibps.in/iebsrdaug26/` (fixture replay of the published IBPS portal table; no live HTTP fetch or DB write).
- **Worked example:**
  1. Official page heading: `EXIM Bank Recruitment — Advt. No. HRM/DM/SRD/2026-27/04`
  2. Notice-wide registration closure row: `Closure of registration of application | 21/10/2026`
  3. Verifier binds the verified heading advertisement + 2-column registration closure row (rejecting printing/editing/fee-payment/exam rows) to the existing listing `post_exim_dm_1` (`Deputy Manager (Information Technology)`).
  4. Result: `outcome: 'update'`, `postId: 'post_exim_dm_1'`, `proposedUpdates: { applicationLastDate: '2026-10-21', currentDocumentDate: null }`.

2. **Focused ESLint (8 files):**
   ```bash
   pnpm exec eslint src/lib/post-identity-matcher.ts src/lib/notice-identity-matcher.ts src/lib/official-source-verifier.ts src/lib/official-source-lookup.ts scripts/post-identity-matcher.test.ts scripts/notice-identity-matcher.test.ts scripts/official-source-verifier.test.ts scripts/official-source-lookup.test.ts
   ```
   - **Result:** `0` errors, `0` warnings.

3. **Unrelated pre-existing blocker:**
   - `pnpm typecheck` has 44 pre-existing errors in untracked `scripts/typing-exam-catalogue.test.ts` (0 errors in any matcher/verifier/lookup file).

## Remaining Live-Adapter Work (Step 3C / Provider Wiring)

- Select live search provider for `LookupAdapters.search`.
- Implement live `LookupAdapters.fetchPage` enforcing:
  - URL scheme/host/SSRF validation on the initial URL and **every redirect hop** before fetching.
  - Streaming response-size cap (`maxBytes`) and `AbortSignal` (`signal`) cancellation.
- Wire `AutomatedNoticeRecord` retry scheduling and DB persistence (`Step 3C`).


## Step 3C — Live Adapter Smoke Test & Local PostgreSQL Integration (2026-12-01)

- **New modules:**
  - `src/lib/official-source-live-adapters.ts` — SSRF-safe live `fetchPage` (validating initial URL and every redirect hop, streaming `maxBytes` cap, `AbortSignal` + `timeoutMs`), `createGeminiSearchAdapter`, and `createGeminiProposalAdapter`.
  - `src/lib/official-source-self-fill-service.ts` — `AutomatedNoticeRecord` retry persistence (`decision: 'retry' | 'claiming' | 'applied'`), unchanged-evidence AI skip, atomic concurrent claim, pre-write stale-value guard, idempotent replay, post-commit `enqueueSyncEvents` + `notifyJobsRevalidated`, and `runDueSelfFillRetries`.
  - `scripts/official-source-self-fill.integration.test.ts` — ephemeral local PostgreSQL (`127.0.0.1:55432`, never Neon) end-to-end test.
- **Read-only live lookup smoke test blocker:**
  - Ran `runBoundedOfficialLookup` with `createGeminiSearchAdapter()` + `createLiveFetchPageAdapter()` + `createGeminiProposalAdapter()` (writes disabled).
  - **Actual blocker:** `GEMINI_API_KEY` in `.env` returned `HTTP 401` from `generativelanguage.googleapis.com` (`decision: unresolved, reason: adapter_error_retryable`). Supplying a valid `GEMINI_API_KEY` (or selecting another search provider) unblocks the live smoke test without code changes.
- **Local PostgreSQL integration results (`2/2` passed):**
  1. Unresolved attempt persisted `AutomatedNoticeRecord` (`decision: 'retry'`, `nextRetryAt > now`, `Post.applicationLastDate` unchanged). Automatic retry via `runDueSelfFillRetries` (without calling collector) filled `applicationLastDate: '2026-10-21'` on the exact same `Post.id`, fired sync/revalidation hooks, and verified via `prisma.post.findUnique`. Replay returned `already_applied` with `wrotePost: false` and `postCount === 1`.
  2. Concurrent claim test (`Promise.all` on the same due retry) produced `['applied', 'claim_conflict']`. Stale-write test refused to overwrite a newer `2026-12-31` deadline with `2026-10-21` (`wrotePost: false`).
- **All focused suites:** `59/59` unit/fixture tests + `2/2` local PostgreSQL integration tests = **`61/61` passing**, `0` ESLint errors across all 11 files.


## Final Deadline Self-Fill Verification (2026-12-01)

- **Two type errors fixed:**
  - `src/lib/official-source-self-fill-service.ts`: `officialUrl` → `url` on `ExistingNoticeSource`.
  - `src/lib/official-source-verifier.ts`: `expectedAdv !== null` narrowing before `containsExactNormalizedToken`.
  - `pnpm exec tsc --noEmit` reports **0 errors** across all matcher/verifier/lookup/self-fill/retry files (only the unrelated untracked `scripts/typing-exam-catalogue.test.ts` remains).
- **Retry entry point wired:** `scripts/run-deadline-self-fill-retries.ts` (`runDeadlineSelfFillRetryEntryPoint`) — bounded batch runner (default limit `5`), recovers expired `claiming` leases, retries `sync_pending` deliveries without rewriting `Post` or calling lookup again, and executes conditional `Post.updateMany` against the verified deadline snapshot.
- **Passed locally (`63/63` tests, `0` ESLint errors):**
  - 4 unit/fixture suites: `59/59` passed.
  - Ephemeral local PostgreSQL integration suite (`scripts/official-source-self-fill.integration.test.ts`): `4/4` passed (unresolved → retry → apply on same `Post.id` → idempotent replay; concurrent claim + stale-write guard; expired `claiming` lease recovery; post-commit sync failure retry without rewriting `Post`).
- **Still blocked on live provider authentication:**
  - `GEMINI_API_KEY` in `.env` initially returned `HTTP 401` because it holds multiple comma-separated keys.

## Final Deadline Self-Fill Status & PR #89 (2026-12-01)

- **PR:** https://github.com/HkSolDev/hodivo/pull/89 (`fix/job-dedup-and-redirects` → `main`)
- **What shipped in this PR (Steps 1–3C):**
  - `src/lib/post-identity-matcher.ts` — deterministic post identity matching (qualifier-preserving titles, verified post codes, conservative `unresolved`).
  - `src/lib/notice-identity-matcher.ts` — deterministic notice identity matching and revision-ordered monotonic deadline resolution (including official revision/correction support).
  - `src/lib/official-source-verifier.ts` — official-source evidence verification (trusted host / issuer-linked portal provenance, excerpt grounding, IBPS 2-column `Closure of registration of application` table support, rejection of printing/exam/admit-card dates and cross-notice/cross-post quotes).
  - `src/lib/official-source-lookup.ts` — bounded HTML search/fetch lookup orchestrator with linked-portal provenance, redirect-host binding, queued/cached provenance upgrade, per-page `AbortSignal` vs. total deadline, `<title>` fallback for IBPS-style portals, trusted-host lead prioritization, and nav-link filtering.
  - `src/lib/official-source-live-adapters.ts` — SSRF-safe live HTML fetch adapter (manual redirect validation up to 5 hops, streaming byte cap, timeout/abort) + Gemini Search Grounding & structured proposal adapters with comma-separated `GEMINI_API_KEY` rotation across all keys on any non-2xx response.
  - `src/lib/official-source-self-fill-service.ts` & `scripts/run-deadline-self-fill-retries.ts` — `AutomatedNoticeRecord` retry persistence, expired-claim recovery, unchanged-section AI skip, conditional `Post.updateMany`, post-commit sync/revalidation hooks (`sync_pending` recovery), and bounded scheduled retry entry point.
- **Verification summary:**
  - Unit & fixture suites (`post-identity-matcher`, `notice-identity-matcher`, `official-source-verifier`, `official-source-lookup`): **59/59 passed**.
  - Local PostgreSQL integration suite (`scripts/official-source-self-fill.integration.test.ts`): **4/4 passed** against ephemeral local Postgres (Neon untouched).
  - Local scheduled update & public API replay check: seeded due retry for `cmx4j0fiy0001wgaqmbbqsprt` → `runDeadlineSelfFillRetryEntryPoint` applied `2026-10-21` from `https://ibpsreg.ibps.in/iebsrdaug26/` → verified `2026-10-21T00:00:00.000Z` via `GET /api/jobs/:id` → replay returned `[]` with `totalPosts: 1` and no extra write.
  - Live Gemini smoke run: confirmed Gemini Search Grounding → live `https://ibpsreg.ibps.in/iebsrdaug26/` fetch → structured `2026-10-21` proposal (`Closure of registration of application | 21/10/2026`) before hitting daily `HTTP 429` quota across local `.env` keys.
  - Focused ESLint (all 12 files): **0 errors, 0 warnings**.
- **Deferred to next stage (out of scope for PR #89):**
  - Prisma schema migration (`Source.noticeKey`, `Post.postKey`, `PostRedirect` on Neon + `SLAVE_DATABASE_URL`).
  - `public-jobs-cache.ts` `308` redirect fallback and `sync-worker.ts` deleted-ID/slug revalidation.
  - `dedupe-existing-jobs.mjs` cleanup of existing duplicates in Neon with `SavedJob` bookmark migration.
  - Post-code saving and production rollout.

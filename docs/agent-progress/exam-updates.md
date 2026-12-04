# Hodivo Exam Updates

## Stage 0 — Baseline and source map

- Coordinator: Codex. Status: checkout created and initial trace recorded.
- IDE folder: /Users/mrblackghost/Work/Projects/aptus-exam-updates
- Branch: codex/exam-updates
- Base: ae22027c658841f4bfd036445a2317179ae5e068, from local origin/main. This includes PR #94 (papers) and PR #93 (zero-SSH ingestion). Remote freshness has not been checked.
- The previous-year-papers worktree has existing changes and remains separate.

| Boundary                  | Existing paths                                                                                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Job to paper              | prisma/schema.prisma, components/jobs/job-detail-content.tsx, components/papers/papers-data.ts, app/papers/[examKey]/page.tsx and app/papers/[examKey]/[paperSlug]/page.tsx |
| Authenticated import      | src/routes/import-jobs.ts, src/routes/import-papers.ts, src/lib/exam-papers-importer.ts                                                                                     |
| Read copy                 | src/lib/sync-outbox.ts, src/lib/sync-queue.ts, src/worker/sync-worker.ts                                                                                                    |
| Public read and discovery | src/routes/papers.ts, app/papers/[examKey]/[paperSlug]/page.tsx, app/sitemap.ts                                                                                             |
| Test patterns             | scripts/import-papers-api.test.ts, scripts/public-papers-api.test.ts, scripts/sync-exam-paper.test.ts, tests/papers-frontend.test.ts                                        |

## Acceptance gates

Backend writes, reads, migrations and sync have one editor. Frontend routes and components have one editor after the backend gate. Independent review has no edit ownership. Assignments and exact boundary contracts are pending.

OpenCode catalog listed opencode/deepseek-v4.1-flash-free. Antigravity catalog responded to agy models. GLM free availability and model execution have yet to be verified.

Initial failing check: pending backend contract and test run.
Passing check: clean feature checkout on the recorded base.
Commit: baseline above. No implementation commit yet.
Next: freeze the batch contract and ownership, then run the focused backend tests before production code changes.

## Backend preparation

- Initial check: `node --import tsx --test scripts/exam-updates-api.test.ts` ran two tests on the baseline. The missing import route returned 404 for both cases. Expected 401 for unauthenticated import and 400 for the wrong payload kind.
- Dependencies installed with `pnpm install --frozen-lockfile`. Prisma Client generated successfully.
- OpenCode DeepSeek `opencode/deepseek-v4.1-flash-free` returned READY. No GLM free model appeared in the OpenCode catalog. Assign DeepSeek the backend lane after contract freeze. The frontend lane remains gated on backend acceptance.
- DRY boundaries: share the token and idempotency plumbing used by the import routes where the contracts match. Extend the existing outbox and stream worker with a recruitment update event. Keep one public visibility rule for detail, list, and job placement. Reuse the job detail composition, Home pill styles, public metadata helper, and sitemap pattern. Keep paper lookup on examKey.
- Next check: run the required backend behavior cases against an isolated write and read database before changing production code.

## Backend test-first gate

- Owner: Codex for the acceptance tests, `scripts/exam-updates-api.test.ts`.
- Disposable Docker PostgreSQL 18, with temporary schemas managed by the existing test helper. Result: 8 tests ran, 8 expected failures, 0 skipped. Missing import route returned 404 instead of 401 for missing credentials, 400 for mismatched details, and 200 for each of the six valid import scenarios. Earlier fixture wiring was corrected before capturing these results.
- Contract exercised by this suite: authenticated POST /api/admin/import-exam-updates with an Idempotency-Key header and an updates array. Each item includes recruitment identity, update fields, kind-specific details, and optional post IDs from the same recruitment. Updated items return their stable IDs and slugs. Public GET /api/exam-updates, GET /api/exam-updates/:slug, and GET /api/jobs/:slug/exam-updates expose published data only. The detail has relatedJobs, which may be empty.
- NVIDIA Nemotron 3.5 Super VL Free (`opencode/nemotron-3.5-super-vl-free`) responded to a test-drafting prompt containing only fictional examples from outside the checkout. Assigned sanitized test drafting and visual review of public or sanitized UI screenshots after frontend verification begins. Its draft usefully emphasized showing the cycle and publication year separately. Its assumptions about shared result downloads and login-free city access do not match the public contract.
- Antigravity returned 429 due to insufficient credits. No GLM free entry was found. No paid fallback used.
- Passing check: pending implementation. Commit: pending backend integration.

## Implementation ownership

- Backend implementation: OpenCode DeepSeek Free owns the Prisma schema and migration, API registration and update routes, update validation and writes, and extensions to the existing sync queue, outbox and worker. Backend tests remain lead-owned.
- Frontend implementation: lead owns app routes, job detail integration, Home controls, and sitemap after backend acceptance. Nemotron Free owns sanitized visual feedback after the UI can be rendered.
- Independent review: Codex review agent owns a read-only assessment of sync ordering and cache freshness. No shared edit paths.
- Added a read-copy acceptance test using separate write and read schemas. It checks that the stream carries the update ID, a standalone update becomes visible after the worker applies it, and a later withdrawal removes it from public reads.
- Read-copy initial check: one focused test ran on disposable Docker PostgreSQL 18 and reached the expected missing import route (404 instead of 200).
- Independent source review: SOURCE-first must upsert Recruitment before Post. UPDATE-first must converge after Post arrives. The existing stream loop may leave handler failures pending until restart, so a foreign-key failure alone would not establish convergence. Verify both orders, supported late association, unlinking and replay on distinct schemas. For job freshness, fetch placements separately or account for both previous and current links when invalidating a composed response.
- Scoped Graphify trace of 11 baseline implementation files produced 137 nodes and 247 edges. It confirmed the import registration, worker dispatch and public paper cache connections. The graph was generated in a temporary directory from the base commit, with no added repository artifacts.
- A separate test now requires imports without Redis to leave a PENDING RECRUITMENT_UPDATE outbox entry. Its initial Docker run reached the expected missing route (404 instead of 200).
- Backend in progress: schema and migration written, Prisma Client generation succeeded. Backend API and worker acceptance remain pending.

## Backend gate — passed locally

- DeepSeek delivered schema, migration, validation/import and public routes, and worker/outbox support. Lead replaced raw SQL job association in the acceptance fixture with the supported authenticated link endpoint.
- Docker PostgreSQL 18 gate: 27 passed, 0 failed or skipped across exam updates, sync worker, paper sync and paper import. Prisma generation, typecheck and focused lint passed in the implementation handoff.
- Broader outbox run: 22 passed, 2 could not execute the ingestion fixture because services/ai/.venv/bin/python is absent in this checkout. This environment gap is still open.
- Next: capture frontend failures before editing the UI. Also verify real link event convergence on separate schemas and correction ordering.
- Commit: backend implementation commit containing this entry.

## Frontend test-first gate

- Owner: DeepSeek Free for frontend routes and integrations, lead for acceptance tests in tests/e2e/tier1-frontend-exam-updates.test.ts. Nemotron Free reviews fictional desktop and mobile screenshots.
- Initial check: the baseline build lacked the Home link and sitemap entry and returned 404 for the listing and standalone detail. The job returned 200 with its existing paper link and lacked the city update. These five failures were recorded before frontend edits.
- An additional Chromium case follows the Home pill to an admit card at desktop and mobile widths, checks the official action and overflow, and can capture fictional screenshots.
- Passing check: production Next build and all six frontend acceptance checks passed, including Chromium at 1440 and 390 pixels. Nemotron Free reviewed four fictional screenshots and identified clipping of the mobile search hint, which was shortened.

## Read-copy correction replay

- Owner: lead. Paths: src/worker/sync-worker.ts and scripts/exam-updates-api.test.ts.
- Initial check: correction-first delivery left the copied supersession reference null even after delivering the original twice.
- Passing check: the same fixture preserves the reference across out-of-order delivery and replay. Local Docker PostgreSQL suite passed 28 tests with no skips, including paper and worker regression coverage.
- Commit: 7df2917. Next: verify the supported job-link lifecycle across both databases.

## Integrated read-copy and sitemap checks

- Owner: lead. Frontend implementation and initial acceptance landed in c33286c. The follow-up changes touch the link endpoint, public list reader, sitemap, and focused regression tests.
- Initial checks: linking a job recorded a SOURCE outbox event but did not publish it in the request path. The list returned no continuation cursor and the sitemap omitted the second page.
- Passing checks: Docker PostgreSQL suite passed 30 tests with no skips, including late association, update-first replay, removal of an explicit job placement, and paginated published reads. Typecheck, focused ESLint, seven job-sharing/SEO tests, and six production-build frontend acceptance tests passed. The sitemap now follows cursors using the existing 100-page crawl bound.
- Next: audit the complete candidate flow and handoff against the original acceptance requirements.

## Acceptance audit and handoff

- Owner: lead. The audited base is ae22027c658841f4bfd036445a2317179ae5e068. Both the previous-year papers and zero-SSH ingestion merges are ancestors. Review c05de47, 7df2917, c33286c, 1605cac, and the commit containing this entry in that order.
- Initial checks: structured schedules and scorecards were rejected on import, a standalone result did not expose its structured scorecard action, and a reference-free update could publish without recruitment identity confirmation.
- Passing checks: verified public reads retain nonconsecutive dates, scorecard windows and distinct city and admit-card actions. The focused Docker suite covers public search by official advertisement and exam name, publication across years, scoped placement, replay, late association and withdrawal. The production build and seven frontend checks cover Home, both tabs, desktop/mobile navigation, matching jobs, standalone detail, sitemap and the preserved paper link. Nemotron reviewed the fictional screenshots and the shortened mobile search hint passed the subsequent browser run.
- HTTP import uses POST /api/admin/import-exam-updates with the existing ingestion token and an Idempotency-Key. Reuse the same recruitment identity across imports. Use issuer plus verified advertisement reference when available. When it is unavailable, set recruitmentIdentityConfirmed to true only after official evidence confirms the exact recruitment and cycle. An unconfirmed publication request is stored in review. Use a stable sourceItemKey per official item. Link a job later using POST /api/admin/exam-updates/link-post.
- Use examSchedule with either dates (YYYY-MM-DD array) or startDate and endDate. A result can supply scorecard with url and optional opensAt and closesAt, plus a separate official notice. Availability belongs to the update payload and stays independent of publication status.
- Local acceptance only. Deployment and broader Python-dependent ingestion fixtures are separate.

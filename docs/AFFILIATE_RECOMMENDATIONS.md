# Affiliate Study Recommendations (v1)

Implemented on 8–9 December 2026 (`PR #100`, merged at `96c29c2`, Vercel ignore fix at `bfbd719`).

## Architecture & Neon-Zero Invariants

- **Shared server-side resolver:** `src/lib/affiliate-recommendations.ts`
- **Modular per-provider catalog:** `content/affiliates/config.json` (`excludedExamKeys`, `examKeyAliases`) + `content/affiliates/providers/{examatlas,testseriespro,amazon,testbook,inrdeals,pw}.json` behind `AffiliateCatalogRepository` (extensible to PostgreSQL/Redis later without changing UI callers), sharing `AFFILIATE_PROVIDER_PRIORITY` in `frontend/affiliate-provider-priority.ts`.
- **Zero new Neon reads, external API calls, background workers, or LLM calls.**
- **Redis cache isolation:** `src/routes/papers.ts` evaluates `resolveAffiliateRecommendation` _after_ `public-papers-cache.ts` so toggling feature flags works immediately without flushing Redis.
- **Fail-open:** Missing/malformed catalog files or resolver errors return `null` and never break official job or paper pages.

## Modes & Providers

| Mode      | Behavior                                                                                                                                                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AUTO`    | Generates a canonical Amazon India search URL (`https://www.amazon.in/s?k=...&tag=hodivo-21`) from reliable exam identity (`examKey`, `examName`, `discipline`, `subject`). Generic post titles without an exam identity (e.g. `Assistant`, `Clerk`, `Technical Assistant`) return `null`. |
| `CURATED` | Uses an active curated entry from `content/affiliates/recommendations.json` (Amazon ASIN → `https://www.amazon.in/dp/<ASIN>?tag=hodivo-21`, or exact allowlisted HTTPS `trackedUrl` for ExamAtlas/Testbook).                                                                               |
| `MIXED`   | Default for relevant ExamAtlas `MOCK_TEST` / `TEST_SERIES` offers: renders two collapsible toggles inside **Recommended study resources** (`Test series` open by default + `Books & ebooks` collapsed).                                                                                    |

### Providers & Security

- **Provider ranking (homepage feeds, curated primary resolution, and inside detail accordions):**
  1. **ExamAtlas** (`examatlas`, priority 5): Referral code `HODIVO` (`https://examatlas.com/?ref=HODIVO`); exact HTTPS host allowlist (`examatlas.com`, `www.examatlas.com`, `examatlas.in`, `www.examatlas.in`); uses exact dashboard-generated product URLs only.
  2. **Test Series Pro** (`testseriespro`, priority 4): Affiliate parameter `?ref=hksoldev` (`https://testseriespro.com/?ref=hksoldev`); exact HTTPS host allowlist (`testseriespro.com`, `www.testseriespro.com`; `exam.testseriespro.com` excluded until referral carry-over is confirmed); category-level mock test packages stored in `content/affiliates/providers/testseriespro.json` with verified exam mappings (`SSC`, `Railways`, `Banking`, `Civil Services`, `Teaching`, `Defence & Police`, `Graduate Engineering`, `Finance & Regulatory`, `PSU & Research`, `Law`, and `Central Government Recruitment`).
  3. **Amazon India** (`amazon`, priority 3): Associates tag `hodivo-21`; strict 10-char ASIN validation (`/^[A-Z0-9]{10}$/`); exact HTTPS host allowlist (`www.amazon.in`, `amazon.in`, `amzn.to`); dynamic previous-year paper search links (`... previous year papers book`). On detail pages ("inside"), Amazon previous-year papers render above Testbook (3rd position).
  4. **Testbook** (`testbook`, priority 2): Exact HTTPS host allowlist (`testbook.com`, `www.testbook.com`); verified exam-specific test series stored in `content/affiliates/providers/testbook.json` alongside referral invite `QYS6V6` (`https://testbook.com/invite/QYS6V6`, `active: true`). Used as mock-test fallback when neither ExamAtlas nor Test Series Pro matches, and positioned after Amazon previous-year papers inside detail cards.
  5. **INRDeals campaigns (currently Bookchor)** (`bookchor` / `inrdeals`, priority 1): Publisher campaigns (`https://publisher.inrdeals.com`, `inventoryId: "Brp2j2"`, `subId1: "hodivo"`) live together in `content/affiliates/providers/inrdeals.json`. Active Bookchor campaign (`campaignId: "p9rrMc"`, `https://inr.li/1dg`, `Competitive Exam Books` / `Browse competitive books`, static campaign link only) ranks 5th in the homepage pool (`homeTrendingStudyResources`) after ExamAtlas, Test Series Pro, Amazon, and Testbook.
- **Physics Wallah (PW):** Exact HTTPS host allowlist (`pw.live`, `www.pw.live`, `store.pw.live`); scaffolded in `content/affiliates/providers/pw.json`.
- **Strict matching & aliases:** Normalizes tiers (`cbt 1` vs `cbt 2`, `paper 1` vs `paper 2`, `tier 1`, `class 1 5` vs `class 11 12`) and subjects/disciplines so unrelated exams never cross-match. Canonicalizes aliases (`cbse-ctet` → `ctet`, `bseb-bihar-stet` → `bihar-stet`, `rrb-ntpc-...` → `rrb-ntpc`) and strips trailing month suffixes (`cbse-ctet-december-2026` → `cbse-ctet`) in `resolveVerifiedExamKey`. Prioritizes `isFree: true` and ExamAtlas exact matches when specificity ties.

## Feature Flags & Kill Switches

All affiliate output is **disabled by default** (`AFFILIATE_ENABLED` must be `'true'`):

- `AFFILIATE_ENABLED`: Global toggle (`true` to enable; default `false`).
- `AFFILIATE_DISABLED_PROVIDERS`: Comma-separated provider keys to disable (e.g. `amazon,examatlas`). Disabling `amazon` also disables `AUTO` fallback.
- `AFFILIATE_EXCLUDED_EXAM_KEYS`: Comma-separated `examKey` values excluded from both curated and `AUTO` recommendations.
- `AMAZON_ASSOCIATES_TAG`: Defaults to `hodivo-21`.

## UI Placements & Analytics

- **Shared component:** `components/recommendations/affiliate-recommendation-card.tsx` (collapsible `<details>` toggles matching `Eligibility & documents`: `Test series`, `Books & ebooks`, `Online courses`).
- **Job detail (`/jobs/[id]`):** Placed right below **Qualification** with a `Study resources` jump-link in the section nav; also renamed `Apply by` → `Last date` across job cards and job detail.
- **Paper detail (`/papers/[examKey]/[paperSlug]`):** Placed below `<PaperReaderTabs />`.
- **Exam paper hub (`/papers/[examKey]`):** Placed after the first 2 papers (or below the list when ≤ 2 papers).
- **Analytics:** Reuses `@vercel/analytics` `track(...)`:
  - `affiliate_impression`: Fires via `IntersectionObserver` (`threshold: 0.5`, visible ≥ 1000ms, deduplicated per offer per page visit).
  - `affiliate_outbound_click`: Fires on outbound link click (`rel="noopener noreferrer sponsored"`).
- **Disclosure & brand-neutral card rule (do not break):** Keep the Amazon Associates disclosure strictly in the site footer (`components/layout/footer.tsx`). **Never** display "earns a commission", "earns from qualifying purchases", "Affiliate link", or external partner/platform names (`Amazon`, `ExamAtlas`, `Test Series Pro`, `TestSeriesPro`, `Testbook`, `Bookchor`, `Physics Wallah`, `PW`) in visible text inside individual study-resource cards (`components/recommendations/affiliate-recommendation-card.tsx`) — use resource-first labels (`Mock tests`, `Previous year papers`, `View mock tests`, `Browse SSC mock tests`, `Check previous year papers`, `Browse competitive books`).

## Homepage handoff — 9 December 2026

The homepage changes are local on `feat/results-ui-refresh`. They have not been committed or deployed as part of this handoff. Preserve the working-tree changes when continuing.

- **Layout:** Jobs, Results, and Admit Cards share an equal-width desktop panel. On phones and tablets they stack in that order. Each list loads more independently. Search and filters are available through the Jobs directory. Existing detail URLs, canonical rules, and sitemap behavior remain in place.
- **Placement:** `frontend/home-view.ts` inserts one study resource after every seven official entries per panel, preferring an unused matching resource from that 7-row window and falling back to top-ranked trending offers in rank order.
- **Selection:** `components/jobs/home-study-resources.ts` uses the existing provider catalog and affiliate feature flags, plus the public trending-job feed. Verified exam and stage matches supplement trending book searches. Listing API metadata includes `examKey` for jobs and a result’s public `nextStage` when recorded.
- **Feed & Homepage links:** The card shows **Study resource**, the title, a neutral provider subtitle (no commission/affiliate warning copy on cards — disclosure stays in the footer), and the tracked provider CTA (`?ref=HODIVO` for ExamAtlas, `tag=hodivo-21` for Amazon, `rel="noopener noreferrer sponsored"`, and click/impression tracking) across both homepage/list feeds and detail pages.
- **Verification:** `tests/affiliate-recommendation-card.test.tsx` covers tracked feed URLs (`?ref=HODIVO` / `tag=hodivo-21`), rank-order slot picking, commission disclosure, and tracked detail links.

## Community prompt & navigation clarity — 10 December 2026

- **Shared hourly rotation:** `frontend/community-links.ts` defines all five platforms (Telegram, WhatsApp Channel, YouTube, Instagram, X) and `getCommunityPrompt(nowMs)` (`completeHours % 5` since `2026-01-01T00:00:00Z`). `components/community/community-prompt.tsx` resolves the pick once on client mount so cached HTML routes stay fresh across hour boundaries without shifting mid-read, and tracks `community_prompt_impression` and `community_prompt_click` via `@vercel/analytics`.
- **Feed placement (revenue-safe):** `homeCommunityPromptIndex` in `frontend/home-view.ts` places the community prompt at staggered slots before slot 7 (after item #3 in Jobs, #4 in Results, #5 in Admit Cards) so **Study resource** cards remain at slots 7, 14, 21…
- **Other placements & footer:** Placed below official actions on job detail (`variant="stacked"`) and exam-update detail (where **Notice information** `<details>` is open by default), dismissible inside the typing session summary, and on papers, archive, how-it-works, and prepare-file pages. `components/layout/footer.tsx` renders all five platforms with shared `SocialIcon` SVGs every hour.
- **Navigation & action clarity:** Primary nav labels updated to `Home · Exam Updates · Typing Practice · Papers · Resize Files`; homepage column links updated to `All jobs`, `All results`, and `All admit cards`; primary detail actions updated to `Apply on official site`, `Check result`, and `Download admit card`.
- **Verification:** `tests/community-prompt.test.tsx` covers hourly rotation, hour boundaries, midnight wraparound, fresh-visit rollover, all five platform renders, and footer coverage; existing unit and browser tests updated for the new labels.

## Responsive homepage, frosted glass & feed refinement — 10 December 2026

- **Responsive homepage layout:** `components/jobs/home-overview.module.css` and `components/jobs/home-catalog-page.tsx` keep a 1-column stack on phones (`< 720px`), a 2-column top (`Jobs` + `Results`) + full-width `Admit Cards` below on tablets (`720px–899px`), and 3 separated rounded cards (`Jobs`, `Results`, `Admit Cards`) on desktop (`>= 900px`). Below `900px`, a compact `Jump to: Jobs · Results · Admit Cards` bar appears above the panels (`<nav aria-label="Jump to section">`).
- **Tablet & mobile navigation:** `public/css/navigation.css` shows full desktop pill labels (`Home`, `Exam Updates`, `Typing Practice`, `Papers`, `Resize Files`) at `>= 760px` (collapsing `" Practice"` / `" Files"` below `1050px` only on typing routes where `.header-mode-switcher` shares the header), and uses `.app-header::before` for the Apple-style frosted blur so `position: fixed` bottom navigation on `< 760px` remains anchored to the viewport bottom.
- **Feed polish & DRY frosted glass tokens:** `public/css/tokens.css` defines shared `--glass-backdrop`, `--glass-bg`, `--glass-dock-bg`, `--glass-border`, `--glass-dock-border`, `--glass-shadow`, and `--glass-dock-shadow` variables reused by `.app-header::before`, mobile `.primary-navigation` dock, `components/jobs/job-section-nav.module.css`, and the floating `position: absolute` section headers in `components/jobs/home-overview.module.css`. Overview feeds hide native scrollbars and gutters (`scrollbar-width: none`, `::-webkit-scrollbar`), alternate row backgrounds (`4%` `--ink` tint), highlight rows on hover with a soft accent blue (`8%` `--accent` + accent title color), and show a spinner footer (`Loading more notices...`) in `components/jobs/home-overview-feed.tsx`.
- **Verification:** `tests/next-navigation.test.ts` updated to verify `390px`, `759px`, `760px`, `820px`, `834px`, and `1440px` layouts, `Jump to:` section bar visibility, frosted `::before` / section header blur and overlap geometry, hidden scrollbars, alternating row colors, and the `Loading more notices...` control; `tests/e2e/tier1-frontend-exam-updates.test.ts` retains the matching overview assertions.

## Deployment & Follow-ups

- **Backend (`aptus-api`):** `deployment/api.Dockerfile` copies `content/affiliates`; deployed `localhost:5000/aptus-api:96c29c22996ddf1766bdcd0734661babdc8e261c` on `akash9568` via Coolify (`pzvqgrcr4r2ruzfxi6mqjq2b`) with `AFFILIATE_ENABLED=true`.
- **Frontend (Vercel):** `deployment/frontend.Dockerfile` copies `src/lib/affiliate-recommendations.ts` and `content/affiliates`; `scripts/vercel-ignore.sh` updated (`bfbd719`) so manual redeploys and `content/affiliates` changes trigger builds.
- **Catalog packaging:** `next.config.ts` traces `./content/affiliates/**/*` across `/`, `/jobs`, `/jobs/**`, `/exam-updates`, `/exam-updates/**`, and `/papers/**`, and `src/lib/affiliate-recommendations.ts` resolves the catalog from `process.cwd()` first so Vercel serverless routes always load `config.json` and `providers/*.json`.
- **Homepage deduplication (11 December 2026):** `components/jobs/home-catalog-page.tsx` passes `excludeResourceIds` sequentially across **Jobs → Results → Admit Cards** via `homeStudyResourceSlots` so two homepage columns never repeat the same fallback book/resource.

## Database-backed recommendations handoff

The shared `StudyResourceMatch` model and its
[additive migration](../prisma/migrations/20261221110000_add_study_resource_matches/migration.sql)
are unstaged in the IDE worktree on `feat/adsense-placement-preview`.
The schema and test agents used separate linked Git worktrees at
`/private/tmp/hodivo-resource-schema` and `/private/tmp/hodivo-resource-tests`.
Both share the same Git repository with the IDE checkout. The IDE worktree
holds the reviewed schema and migration. Preserve unrelated working changes.

### Data and matching decisions

- Store a resource once. Use its internal path for Hodivo practice and attach verified
  external offers for Amazon, Exam Atlas, or Test Series Pro. Preserve the existing
  explicit job picks and reuse the shared match across jobs, papers, exam updates,
  admit cards, and results. Keep unverified destinations as null in research drafts.
- A match requires a canonical exam key. Stage, subject, language, and paper slug
  narrow that match when supplied. Normalize blank qualifiers to null before
  writing. The PostgreSQL unique index treats absent qualifiers as equal so an
  import retry cannot duplicate the same match. Use a database-backed conflict-safe
  write because Prisma does not expose a compound selector for this index.
- Keep official actions first. Rank by student intent and fit. A confirmed typing
  stage can lead with Hodivo practice, and a job can lead with a verified Amazon
  book. Offer multiple distinct resources when they serve different needs.
  Result pages and feeds should require a confirmed next stage for paid offers
  and skip them after final selection.

### Resume here

1. Execute the additive migration on isolated PostgreSQL 18 and verify that
   two imports of the same scope with null qualifiers produce one row.
   Prisma validation and cross-review passed. The local primary and replica
   are both PostgreSQL 18.7. The migration ledger and index checks passed on
   both. A rollback-only primary check inserted one match from two identical
   null-qualified scopes and left no synthetic resource. The admin import
   retry still needs an end-to-end check once the writer exists.
2. Define the admin request and public response in the coordination contract.
   Reuse exam-update import authentication and idempotency. Write the resource,
   offers, matches, and durable outbox event in the same primary transaction.
3. Apply the outbox event through the Redis worker and verify replica readback.
   Check replay, a Redis outage during import, and public reads with Neon
   unreachable. Revalidate affected routes after the replica commit.
4. Reuse the current recommendation card and provider tracking. The catalog
   resolver already supports multiple distinct Amazon offers. The IDE feed now
   requires an exact match for the confirmed next stage on results. The IDE
   regression passed after reproducing an off-stage Prelims mock on a Mains
   result. Keep the resolver's `requireExactStage` support in the same release.
   The broader acceptance matrix lives in `tests/study-resource-acceptance.md`
   in the test worktree.

Backend and frontend still use the provider catalog at runtime. Production
rollout and live affiliate verification are pending.

### Review checkpoint for the next agent

Review baseline: `feat/adsense-placement-preview` at `f6ef666` plus the
unstaged IDE changes in `/Users/mrblackghost/Work/Projects/aptus-adsense-preview`.
The schema and test worktrees above and `/private/tmp/hodivo-study-first` are
linked worktrees. Preserve unrelated IDE changes. Inspect the dirty diff in
`hodivo-study-first` before reusing it because it contains a separate catalog
prototype. The IDE checkout is the integration target.

- **Storage.** Prisma validation passes. The migration can deduplicate a match
  only after the writer resolves the same resource ID. Before implementing the
  admin import, agree how external resources get stable IDs, what counts as a
  distinct provider product, and how edits or deactivation retire stale offers
  and matches. Decide how catalog discipline maps to subject or explicit job
  picks before backfill. Verify nullable scope collisions, concurrent retries, existing job
  picks, complete replica replay, and replica reads with the primary unavailable.
- **Recommendations.** 58 focused IDE tests passed after the feed fix. The
  regression also covers unknown next stage, final selection, a matching Tier I
  resource, and existing admit-card behavior. The first-party typing placement
  and database integration are pending. Reuse the shared card.
  Rank by stage fit and student need, deduplicate by resource, and allow
  distinct products without the catalog's per-provider cap.
- **Local examples.** Open `/exam-updates/local-demo-ssc-cgl-tier-1-admit-card`
  and `/exam-updates/local-demo-ssc-cgl-screening-result` on `http://localhost:8080`
  with the local stack running and `AFFILIATE_ENABLED=true`. Saved responses in
  `/private/tmp/hodivo-study-demo.html` and `/private/tmp/hodivo-study-result.html`
  show the Tier I mock and `ref=HODIVO`. The synthetic notices were seeded in
  the local DB. The offer was supplied by JSON. Fresh preview requests were
  unavailable during the review. Keep those files as historical proof.
- **IDE checks.** `pnpm typecheck`, `pnpm lint --max-warnings=0`, and
  `git diff --check` passed during the review. For continued work, assign routine
  testing and local Docker verification to agents and have them report the
  commands and results to the coordinator.

### Paper links to a specific job

Paper imports accept an optional `jobId` containing the job's `Post.id`.
Omission leaves an existing link unchanged and creates new papers unlinked.
Explicit `null` clears the link. An unknown ID rejects that item. Deleting
the job clears the link and preserves the paper and answer key. Replica sync
loads the job first if its paper event arrives ahead of the job event.

Paper detail lists the exact job first and keeps exam-wide related jobs for
navigation. Only the job identified by `paper.jobId` can contribute offers.
The route resolves that job's curated catalog picks with the same job context
used on job detail, then checks those products against the paper's own scope.
Explicit paper stage takes precedence over a conflicting title or slug for
tiered inherited offers. Untiered offers still need to fit the other paper
qualifiers. A null paper recommendation remains blank to respect catalog
exclusions and suppression.

The paper's curated offer stays first. Compatible job products can supplement
it, with duplicate destination URLs removed. If the paper has only its usual
search fallback, compatible curated job products can take its place. The route
does not inherit the job's generic search links. The same provider URL handling
preserves tracking across both pages. Unlinked papers and answer-key-only papers
continue to use the standalone paper path when no linked offer fits.

This slice uses the JSON catalog. The shared database resource writer, outbox
and replica sync, and public resource reads remain pending. A job-only edit or
deletion may leave an already cached paper page stale until the next refresh.

The integration used `/private/tmp/hodivo-paper-exact-job-schema` for the
migration and `/private/tmp/hodivo-paper-linked-offers` for catalog behavior
and the stage-priority regression. The reviewed code is in the IDE checkout.
The combined 48-test run passed, including exclusion of related-list jobs from
offer inheritance, Roman tier aliases, authoritative stage, discipline, provider
tracking, and answer-key retention. The linked-paper slice has no deployment,
browser verification, or live affiliate attribution evidence.

### Separate follow-up for SEO titles

Migration `20261219140000_add_content_seo_titles` added nullable SEO titles for jobs,
exam updates, papers, and mock tests. The current IDE diff wires the exam-update
title from admin validation through persistence, the public API, and detail
metadata. The worker already copies the full update row and revalidates the
detail page. Exam-update detail tests passed. The API test run without a test
database skipped persistence and sync cases. The other three route families
still need their own import, read, and metadata wiring.

An ordinary reimport currently clears the title because omitted `seoTitle`
becomes null and is written over the old value. Establish omission as preserve
and explicit null as clear in the next SEO slice. Check whether the editorial
length budget should apply to stored overrides, which currently accept up to
200 characters. Verify one title through local admin import, replica, API, and
rendered HTML while preserving the visible heading and canonical URL. A live
backfill starts with one verified record and readback after a separately
authorized release. Candidate lists under `/tmp/hodivo-backfill` are historical
research and need review before use.

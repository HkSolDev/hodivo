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

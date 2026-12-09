# Affiliate Study Recommendations (v1)

Implemented on 8–9 December 2026 (`PR #100`, merged at `96c29c2`, Vercel ignore fix at `bfbd719`).

## Architecture & Neon-Zero Invariants

- **Shared server-side resolver:** `src/lib/affiliate-recommendations.ts`
- **Editable catalog:** `content/affiliates/recommendations.json` behind `AffiliateCatalogRepository` (extensible to PostgreSQL/Redis later without changing UI callers).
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

- **Amazon India:** Associates tag `hodivo-21`; strict 10-char ASIN validation (`/^[A-Z0-9]{10}$/`); exact HTTPS host allowlist (`www.amazon.in`, `amazon.in`, `amzn.to`).
- **ExamAtlas:** Referral code `HODIVO` (`https://examatlas.com/?ref=HODIVO`); exact HTTPS host allowlist (`examatlas.com`, `www.examatlas.com`, `examatlas.in`, `www.examatlas.in`); uses exact dashboard-generated product URLs only.
- **Strict matching:** Normalizes tiers (`cbt 1` vs `cbt 2`, `paper 1` vs `paper 2`, `tier 1`, `class 1 5` vs `class 11 12`) and subjects/disciplines so unrelated exams never cross-match. Prioritizes `isFree: true` mock tests when specificity ties.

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
- **Disclosure:** Amazon Associates disclosure added to the site footer (`components/layout/footer.tsx`).

## Deployment & Follow-ups

- **Backend (`aptus-api`):** `deployment/api.Dockerfile` copies `content/affiliates`; deployed `localhost:5000/aptus-api:96c29c22996ddf1766bdcd0734661babdc8e261c` on `akash9568` via Coolify (`pzvqgrcr4r2ruzfxi6mqjq2b`) with `AFFILIATE_ENABLED=true`.
- **Frontend (Vercel):** `deployment/frontend.Dockerfile` copies `src/lib/affiliate-recommendations.ts` and `content/affiliates`; `scripts/vercel-ignore.sh` updated (`bfbd719`) so manual redeploys and `content/affiliates` changes trigger builds.
- **Known follow-up:** On Vercel serverless functions, `fs.readFileSync('content/affiliates/recommendations.json')` is not automatically traced into the bundle (falling back to `AUTO` Amazon); switching to a static JSON import will enable `MIXED` ExamAtlas directly on Vercel pages.

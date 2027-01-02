# Hodivo SEO Architecture, UX Invariants & Guardrails

Updated: 30 November 2026 (`feat/seo-levels`)

This document records **what** Hodivo (`https://hodivo.app`) implements for search visibility and UX, **why** each architectural decision was chosen, and the **hard guardrails** future engineers and AI assistants must preserve so changes never trigger Google Search Console (GSC) penalties, Soft-404s, crawl waste, or layout regressions.

---

## Roadmap Status (`feat/seo-levels`)

| Level | Scope                                                                                                       | Status                        |
| :---- | :---------------------------------------------------------------------------------------------------------- | :---------------------------- |
| **0** | SEO guardrails doc + DRY rules in `CODING_STANDARD.md`                                                      | Done (`cdee867`)              |
| **1** | Permanent `/jobs` & `/jobs/closed` archive + footer links + `sitemap.xml` archive URLs                      | Done (`cdee867`)              |
| **2** | Expired `200 OK` + `Article` & `BreadcrumbList` JSON-LD + `SimilarJobsShelf` + prep tools                   | Done (`7ec16ff`)              |
| **3** | Clean hubs (`/jobs/<hub>`), anti-Soft-404, State/Sort/UI polish, Apple Footer, `/how-it-works`              | Done (`3816596`)              |
| **4** | Readable keyword slugs (`/jobs/<clean-title>-<year>-<shortId>`), permanent `308` redirects, backfill script | Implemented (ready to commit) |

---

## 1. Core SEO & Search Console Principles

1. **Permanent Job URLs (`200 OK` forever):**
   - Never delete or return `404` for expired `/jobs/[id]` pages. `getPublicJob()` in `src/lib/public-jobs.ts` intentionally fetches jobs regardless of `applicationLastDate`.
   - Deleting expired notices destroys accumulated backlinks, seasonal exam authority, and historical search traffic.
2. **Strict `JobPosting` Expiration (IST Calendar Boundary):**
   - `jobPostingJsonLd()` in `components/jobs/job-sharing.ts` emits `schema.org/JobPosting` **only** when `officialPostedDate` is verified and `applicationLastDate >= indiaDateKey(now)` (`Asia/Kolkata` midnight).
   - Once `applicationLastDate` passes, `jobDetailJsonLd()` strips `JobPosting` (preventing GSC expired-job warnings) and emits `Article` + `BreadcrumbList` JSON-LD instead, while `JobDetailContent` displays a clear closed notice, `SimilarJobsShelf` (`pickSimilarOpenJobs`), and preparation tool links.
3. **Parameterized Queries vs. Clean Indexable Hubs:**
   - Query-string combinations on `/` (`/?q=...`, `/?state=...`, `/?qualification=...`, `/?sort=...`, `/?layout=...`, `/?page=1`) emit `robots: { index: false, follow: true }` and canonicalize to `https://hodivo.app/` (`homeCatalogMetadata` in `components/jobs/job-sharing.ts`).
   - Only clean paginated root routes (`/?page=2`, `/?page=3`, … without filter/sort overrides) self-canonicalize cleanly for deep crawl traversal.
   - **Rule:** Never try to rank query-string filter URLs in Google. Every rankable category, state, or urgency view lives at a parameter-free path (`/jobs`, `/jobs/closed`, `/jobs/<hub>`) registered in `JOB_HUBS` (`components/jobs/job-hubs.ts`).
4. **Anti-Soft-404 Rule (`noindex` when empty or refined + Populated-Only Sitemap):**
   - Unknown `/jobs/<invalid>` slugs must return HTTP `404` (`notFound()`).
   - Valid hubs in `JOB_HUBS` return `200 OK`, dynamically compute the current IST year (never hardcode years), and set `robots: { index: false, follow: true }` inside `hubMetadata()` whenever **either**:
     - the hub has `0` matching jobs, **or**
     - query refinements are applied (`?qualification=`, `?sort=`, `?state=` checked via `isHubRefined`), canonicalizing back to the clean unrefined hub path.
   - `buildSitemapEntries()` in `app/sitemap.ts` includes only hubs where at least one live job matches `jobMatchesHub(job, hub)`. Empty hubs never appear in `sitemap.xml`.
5. **No Orphan Pages & Intentional Crawl Equity:**
   - Every `/jobs/[id]` page is reachable through `/`, `/jobs`, `/jobs/closed`, and `/jobs/<hub>`, and links outward to hub pages, up to 6 similar open jobs, and prep tools (`/tools/prepare-file`, `/typing`, `/typing/exam`).
   - Global navigation links in [`Footer`](components/layout/footer.tsx) distribute link equity only to indexable routes—never to `noindex` private/auth routes (`/saved`, `/profile`, `/results`, `/sign-in`).

---

## 2. Architecture & Design Decisions ("Why We Built It This Way")

### A. State Filtering & Production Backend Compatibility

- **Single source of truth:** `INDIAN_STATES` (33 Indian states/UTs) and `normalizeIndianState()` live once in `frontend/public-job-filters.ts` and are reused by `STATE_HUBS` (`components/jobs/job-hubs.ts`), `StateSelectField` / `StateSelectNav` (`components/jobs/job-search-controls.tsx`), and `JobsArchiveView` (`components/jobs/jobs-archive-view.tsx`).
- **Two clean URL behaviors depending on context:**
  - **Home (`/`):** The landing view links to the dedicated Jobs and Exam Updates listings. The Jobs directory hosts search and filters. Existing filtered homepage URLs such as `/?state=<State>#jobs` still render the filtered catalog and use `noindex, follow` with canonical `/`. The [homepage handoff](AFFILIATE_RECOMMENDATIONS.md#homepage-handoff--9-december-2026) records the preview layout, study-resource slots, and verification.
  - **Hubs & `/jobs`:** `StateSelectNav` navigates to the canonical state hub `/jobs/<state-slug>` (`stateHubSlug`) when on `/jobs` or switching states on a state hub; on non-state hubs (like `/jobs/graduate`) it applies `?state=<State>` (canonicalized to the unrefined hub + `noindex, follow`).
- **CRITICAL Deployment Invariant (`BACKEND_INTERNAL_URL=https://hodivo.app`):**
  - While local `.env` points `BACKEND_INTERNAL_URL` to production (`https://hodivo.app`), production `/api/jobs` may lag behind local `src/lib/public-jobs.ts`.
  - Therefore:
    1. `src/lib/public-jobs.ts` implements full `filters.state` matching across `postName`, `organization`, and `reviewedDetails.locations` (using Prisma JSON `array_contains`) **and** includes `reviewedDetails.locations` inside `filters.q`.
    2. `STATE_HUBS` define `filters: { q: state, ... }` and `fetchPublicJobs()` in `components/jobs/catalogue-grid.tsx` forwards a solo `filters.state` (when `filters.q` is empty) via `q: filters.state` as well as `state`.
  - **Do not simplify `fetchPublicJobs` back to `?state=` only** without confirming production `hodivo.app` API deployment supports `filters.state` and `reviewedDetails.locations`.

### B. 3-Pill Sort Policy (`Latest`, `Trending`, `Closing soon`)

- **UI change & reason:** Removed `"Closing last"` (`furthest`) from visible sort pills (`PUBLIC_SORT_OPTIONS` in `frontend/public-job-filters.ts`). Job aspirants look for newest notices, popular drives, or urgent closing deadlines—not deadlines furthest in the future.
- **Backward-compatibility guardrail:** Keep `'furthest'` accepted internally by `readJobFilters()`, `src/lib/public-jobs.ts`, `src/routes/jobs.ts`, and `components/jobs/home-recommendations.tsx` so deep links and API consumers do not break cleanly if `?sort=furthest` arrives.

### C. Hub & Home Toolbar Consistency (`Apple Hierarchy`)

- **Hub Header & Toolbar (`components/jobs/jobs-archive-view.tsx`, `catalogue-grid.module.css`):**
  - Order follows Apple visual hierarchy: **Breadcrumb** → **Title (`<h1>`) + count** (paired top-right with `[ List | Cards ]` switch) → unified `.hubToolbar` card (`Qualification` `pillRail`, `Sort` pills, `State` dropdown).
  - Qualification filter uses Home’s exact `searchStyles.pillRail` across **all** hubs (including `/jobs/graduate`, `/jobs/diploma`, etc.) instead of plain `"Also check:"` text links; switching degrees on a degree hub navigates directly to that degree’s canonical hub via `qualificationPillHref()` rather than stacking query params.
- **Scroll clarity & noise removal:**
  - `.catalogue` sets `scroll-margin-top: calc(var(--site-header-height, 76px) + var(--space-5))` so hash jumps (`#jobs`) clear the sticky header cleanly.
  - Removed redundant `<details className="home-browsing-help">About search and deadlines</details>` under pagination; deadline verification rules are covered cleanly in the footer notice and `/how-it-works`.

### D. Footer Directory & Social Links (`components/layout/footer.tsx`)

- **Structure (Apple 3-Tier Pattern):**
  1. Top footnote strip (verify source notice disclaimer).
  2. Data-driven 4-column directory (`FOOTER_COLUMNS` in `footer.tsx` → 2×2 grid on `< 760px` mobile):
     - **Explore jobs:** `/jobs`, `/jobs/closed`, `/jobs/graduate`, `/jobs/12th-pass`, `/jobs/10th-pass`, `/corporate/jobs`
     - **Exam tools:** `/prepare/government`, `/corporate/prepare`, `/papers`, `/typing`, `/typing/exam`, `/typing/leaderboard`, `/typing/progress`, `/tools/prepare-file` (`prefetch={false}`)
     - **Guide:** `/how-it-works` (`"How Hodivo works"`), `/`, `/jobs/diploma`, `/jobs/postgraduate`
     - **Connect:** YouTube (`https://www.youtube.com/@Hodivo`), X (`https://x.com/HodivoApp`), Instagram (`https://www.instagram.com/hodivoapp/`) with `target="_blank" rel="me noopener noreferrer"` and inline monochrome SVG icons (`SocialIcon`).
  3. Bottom wordmark bar (`Hodivo` + brand dot + tagline).
- **Do-Not-Break SEO & DOM Rules in Footer:**
  - **No `<h2>`/`<h3>` inside Footer:** Column titles use `<p id={...}>` + `aria-labelledby` inside `<nav aria-label="Footer navigation">` so global footer columns never pollute the document heading outline (`<h1> → <h2> → <h3>`) of job detail or hub pages.
  - **Preserve `"How Hodivo works"` and `"Typing practice"` link labels:** Tested by `tests/next-navigation.test.ts` and `tests/typing-practice.test.ts` and critical for crawler discovery.
  - **Keep `.site-footer` class on `<footer>`:** `public/css/layout.css` hides `body:has(#typing-title) .site-footer` and `body:has(#typing-exam-title) .site-footer` for zero-scroll typing views.
  - **No `noindex` links in Footer:** Keep `/saved` and `/profile` out of the global footer so crawler equity flows only to indexable pages.

### E. `/how-it-works` (`app/how-it-works/page.tsx`)

- Updated from legacy prototype copy (`03 / BEFORE YOU APPLY`) to a 2×2 card overview matching the real current product (filter notifications → profile matching → typing & file-prep tools → official PDF verification).
- Preserves `publicPageMetadata` (`HOW_IT_WORKS_SEO_TITLE`, `HOW_IT_WORKS_SEO_DESCRIPTION`) and canonical `https://hodivo.app/how-it-works`.

---

## 3. File Ownership Map

| Concern                                                                            | Source of Truth                                                         |
| :--------------------------------------------------------------------------------- | :---------------------------------------------------------------------- |
| Canonical URLs, `JobPosting`/`Article` JSON-LD, `homeCatalogMetadata`              | `components/jobs/job-sharing.ts`                                        |
| Clean hub registry (`JOB_HUBS`), `STATE_HUBS`, `hubMetadata`, `isHubRefined`       | `components/jobs/job-hubs.ts`                                           |
| Open directory (`/jobs`) reuses shared Home All Jobs catalog UI + archive metadata | `app/jobs/page.tsx` → `components/jobs/home-catalog-page.tsx`           |
| Archive/Hub view (`JobsArchiveView`) & shared state/degree links                   | `components/jobs/jobs-archive-view.tsx`                                 |
| `PUBLIC_SORT_OPTIONS`, `INDIAN_STATES`, `readJobFilters`                           | `frontend/public-job-filters.ts`, `frontend/home-view.ts`               |
| `StateSelectField`, `StateSelectNav`, `JobSortControl`, `JobSearchRegion`          | `components/jobs/job-search-controls.tsx`                               |
| `robots.txt` & disallowed private paths                                            | `app/robots.ts`                                                         |
| Dynamic populated-only `sitemap.xml` (`buildSitemapEntries`)                       | `app/sitemap.ts`                                                        |
| Open/closed deadline bounds & PostgreSQL queries                                   | `src/lib/application-deadline.ts`, `src/lib/public-jobs.ts`             |
| Job detail + Hub dispatch (`[id]/page.tsx`) & closed detail UX                     | `app/jobs/[id]/page.tsx`, `components/jobs/job-detail-content.tsx`      |
| Global SEO directory footer & official social links (`rel="me"`)                   | `components/layout/footer.tsx`, `components/layout/footer.module.css`   |
| Live product explainer (`/how-it-works`)                                           | `app/how-it-works/page.tsx`, `app/how-it-works/how-it-works.module.css` |

---

## 4. Pre-PR SEO & Regression Checklist

Before committing or merging any PR that touches routes, metadata, sitemaps, filters, footer, or job pages:

- [ ] Expired `/jobs/[id]` pages still return `200 OK`, strip `JobPosting` JSON-LD, and emit `Article` + `BreadcrumbList`.
- [ ] Every public page sets `alternates.canonical` using `trustedPublicOrigin(..., { allowLocalhost: false, fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN })`.
- [ ] Parameterized search/filter/state URLs on `/` (`/?q=...`, `/?state=...`, `/?sort=...`) remain `noindex, follow` with canonical `/`.
- [ ] Hubs with `0` jobs or query refinements (`isHubRefined`) remain `noindex, follow`; `buildSitemapEntries` excludes empty hubs.
- [ ] Unknown `/jobs/<invalid>` routes return real `404` (`notFound()`).
- [ ] Footer links avoid `noindex` routes (`/profile`, `/saved`), preserve `"How Hodivo works"` & `"Typing practice"`, keep `.site-footer` hook, and do not introduce `<h2>`/`<h3>` headings.
- [ ] Private routes (`/profile`, `/saved`, `/results`, `/sign-in`, `/auth/`, `/admin/`, `/api/`) remain disallowed in `app/robots.ts`.

## Internal links for crawling (2 January 2027)

- `/jobs` lists every hub that has jobs (`components/jobs/hub-directory.tsx`),
  streamed after the job list. It and the sitemap count with
  `components/jobs/populated-hubs.ts`: one API request per hub, cached for an
  hour. A failed count keeps the page's link but fails the sitemap. Missing still:
  a bulk count endpoint.
- Job lists (government and corporate) have numbered page links: first, last,
  neighbours and every tenth page (`components/jobs/page-numbers.tsx`).
- `/corporate/jobs` shows all countries until the visitor picks one. Guessing the
  country showed crawlers, which mostly visit from the US, only US jobs.
- Keep page links in server HTML. `components/use-feed-loader.tsx` adds three
  pages on scroll for corporate jobs and exam updates, one for the jobs archive,
  then offers Load more. Without an observer the button appears immediately.
  The home catalogue scrolls until the visitor jumps to the footer.
- Corporate jobs uses the exam feed's alternating ad positions across all loaded
  cards. Google positions are local previews until a dedicated ID is available.
  Direct placements use `corporate-jobs-feed`.

## Duplicate exam notices (2 January 2027)

For the [12 approved pairs](INDEXING_DUPLICATES.md), Next.js sends a 308 to the
Keep URL before rendering. The API uses the [same map](../src/lib/exam-update-redirects.ts)
to exclude duplicate slugs before counting and paging feeds, including the
archive used for the sitemap, and before limiting related notices, corrections
and job links. Both records stay published for historical references.
After rollout, check the redirects and refreshed sitemap on the live site.

## Share previews and hidden pages (31 December 2026)

- Every main page's share description opens with the reader's moment ("Form says
  'file too large'?"), then says what the page does. Keep new ones in that style,
  and only claim what the page really offers.
- All share pictures carry the logo (`components/layout/share-brand.tsx`).
- `/how-it-works` no longer matches the product, so it is hidden: kept in the
  code, `noindex`, and out of the sitemap, footer, `llms.txt` and API catalog.
  To bring it back, update the text first, then `lib/seo-registry.ts`.
- `public/llms.txt` has a table that sends a person's request to the right page.
  Update it when a feature is added or removed.

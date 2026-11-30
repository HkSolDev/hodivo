# Hodivo SEO Architecture & Guardrails

This document records **why** Hodivo (`https://hodivo.app`) structures its URLs, metadata, JSON-LD, sitemaps, and internal links the way it does, so future changes never accidentally drop search rankings or trigger Google Search Console (GSC) penalties.

---

## 1. Core Principles

1. **Permanent Job URLs (`200 OK` forever):**
   - Never delete or `404` expired `/jobs/[id]` pages. `getPublicJob()` in `src/lib/public-jobs.ts` intentionally fetches jobs regardless of `applicationLastDate`.
   - Deleting expired jobs destroys backlinks and search authority.
2. **Strict `JobPosting` Expiration (IST Calendar Boundary):**
   - `jobPostingJsonLd()` in `components/jobs/job-sharing.ts` emits `schema.org/JobPosting` **only** when `officialPostedDate` is known and `applicationLastDate >= indiaDateKey(now)`.
   - Once `applicationLastDate` passes (midnight IST), `JobPosting` MUST be omitted to avoid Google Search Console expired-job violations; expired pages should show a clear closed notice and `Article` + `BreadcrumbList` JSON-LD instead.
3. **Parameterized URLs vs. Clean Indexable Hubs:**
   - Query-string filter/sort URLs on `/` (e.g. `/?sort=soonest&layout=rows...`, `/?q=...`, `/?qualification=...`) intentionally emit `robots: { index: false, follow: true }` and canonicalize to `https://hodivo.app/` (`homeCatalogMetadata` in `components/jobs/job-sharing.ts`).
   - **Rule:** Never rely on `?sort=...` or `?qualification=...` to rank in Google. Any landing page meant to rank (e.g. _Latest_, _Closing Soon_, _10th Pass_, _Rajasthan_) MUST have a clean, parameter-free canonical path under `/jobs/...`.
4. **Anti-Soft-404 Rule:**
   - Unknown or typoed `/jobs/<invalid>` routes must return a real `404` (`notFound()`).
   - Never publish/index a hub page with `0` jobs as an empty shell without either active jobs, closed-archive fallback content, or `noindex` until inventory exists.
5. **No Orphan Pages (Crawl-Graph Rule):**
   - Every `/jobs/[id]` page (open or closed) must be reachable via internal `<a href>` links (from `/`, `/jobs`, or hub pages) and should link outward to:
     - Relevant hub/category pages (qualification, state)
     - 3–4 similar **open** jobs
     - Hodivo preparation tools (`/tools/prepare-file`, `/typing`, `/typing/exam`)

---

## 2. File Ownership Map

| Concern                                                     | Source of Truth                                                    |
| :---------------------------------------------------------- | :----------------------------------------------------------------- |
| Canonical URLs, `JobPosting` JSON-LD, `homeCatalogMetadata` | `components/jobs/job-sharing.ts`                                   |
| `robots.txt` & disallowed private paths                     | `app/robots.ts`                                                    |
| Dynamic `sitemap.xml`                                       | `app/sitemap.ts`                                                   |
| Open/closed job filtering (`activeApplicationWhere`)        | `src/lib/application-deadline.ts`, `src/lib/public-jobs.ts`        |
| Job detail page & metadata                                  | `app/jobs/[id]/page.tsx`, `components/jobs/job-detail-content.tsx` |

---

## 3. Pre-PR SEO Checklist

Before merging any PR that touches routes, metadata, sitemaps, or job pages:

- [ ] Expired `/jobs/[id]` pages still return `200 OK` and omit `JobPosting` JSON-LD.
- [ ] Every public page sets `alternates.canonical` using `trustedPublicOrigin(..., { allowLocalhost: false, fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN })`.
- [ ] Parameterized search/filter URLs on `/` remain `noindex, follow` (do not leak duplicate query URLs into the index).
- [ ] New indexable hub routes are added to `app/sitemap.ts` and have real `404` handling for invalid slugs.
- [ ] Private routes (`/profile`, `/saved`, `/results`, `/sign-in`, `/auth/`, `/admin/`, `/api/`) remain disallowed in `app/robots.ts`.

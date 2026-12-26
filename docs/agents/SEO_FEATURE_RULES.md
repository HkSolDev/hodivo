# SEO rules for public features

Read before adding or changing a public page, or public data.

## SEO & Public Feature Discovery Rule

Every new public Hodivo feature must follow `docs/SEO_DISCOVERY_ARCHITECTURE.md`:

- **API-First Data Ingestion & Indexing Rule:** Whenever adding or updating public data (jobs, exam updates, previous-year papers, or mock tests), always call the backend/admin HTTP API (`/api/internal/ingest`, `/api/admin/import-mock-tests`, etc.) thoroughly rather than bypassing it with direct DB/SQL writes. That ensures `SyncOutbox` → `src/worker/sync-worker.ts` → `slave-db` → `src/lib/notify-jobs-revalidation.ts` (Next.js ISR + `/sitemap.xml`) → `submitIndexNowUrls` (`src/lib/indexnow.ts`) runs automatically on every change.
- **Read-Split & Caching Invariant:** Public GET endpoints (`/api/jobs*`, `/api/papers*`, `/api/exam-updates*`, `/api/mock-tests*`, `/api/typing/*`) must read from `SLAVE_DATABASE_URL` (`prismaRead`) + Redis, never Neon. Keep public catalogue pages (`/mock-tests`, `/mock-tests/[examKey]`, `/papers*`, `/jobs/[id]`) cacheable via explicit ISR (`revalidate` + `/api/revalidate-jobs`), while keeping interactive practice execution (`[setSlug]` attempts), `/profile`, `/saved`, `/results`, and `/api/auth/*` session-gated and `no-store`.
- Declare its route family, indexability, sitemap, IndexNow, and Google Indexing API eligibility in `lib/seo-registry.ts`.
- Provide unique metadata, canonical URL (`https://hodivo.app/...`), and crawlable server-rendered HTML without login gates (keep private execution/attempts session-gated). Do **not** set `metadataBase` on `app/layout.tsx` (Next.js strips the trailing `/` on `https://hodivo.app/` and breaks canonical tests).
- Preserve `public/ads.txt`, `app/indexnow-key.txt/route.ts`, `app/robots.ts`, and `app/sitemap.ts`; keep `INDEXNOW_ENABLED=false` in all preview, development, and fallback services.
- **Docker Build Parity:** Whenever Next.js (`app/`, `components/`, `proxy.ts`) imports a new module under `lib/`, `src/lib/`, or `content/`, add the matching `COPY` instruction to `deployment/frontend.Dockerfile`.
- Wire content mutations through `SyncOutbox` → `src/worker/sync-worker.ts` → `src/lib/notify-jobs-revalidation.ts` for ISR + `/sitemap.xml` + IndexNow.
- Never submit non-`JobPosting` educational pages (mock tests, papers, exam updates, typing) to Google's Indexing API.

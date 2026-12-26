# Production Deployment: Cloud Run / Vercel Frontends + Self-Hosted API (Cloudflare Tunnel)

Last verified: 2026-12-17

## 1. Current Topology

Hodivo/Aptus runs a split production architecture: **Google Cloud Run (`hodivo-frontend-preview`, `asia-south1`, project `learning-n8n-470616`)** currently serves live `https://hodivo.app` traffic behind Cloudflare, **Vercel (`hodivo-main`)** acts as a mirrored frontend deployment, and **Coolify on `akash9568` (`ghost_server`)** runs the Fastify API (`aptus-api`), `hodivo-sync-worker`, `hodivo-slave-db` (PostgreSQL 18 read-copy), `hodivo-redis-public`, and a fallback Coolify frontend (`https://aptus.novaraorigin.com`), with **Neon PostgreSQL** as the primary write DB.

| Surface                | Public URL                       | Host / Runtime                                                             | Upstream / Notes                                                   |
| ---------------------- | -------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Primary Frontend       | `https://hodivo.app`             | Cloudflare → Cloud Run (`hodivo-frontend-preview`, `asia-south1`)          | `deployment/frontend.Dockerfile`; calls `https://api.hodivo.app`   |
| Mirror Frontend        | `https://hodivo-main.vercel.app` | Vercel (`hodivo-main`, `bom1`)                                             | `BACKEND_INTERNAL_URL=https://api.hodivo.app`                      |
| Backend API            | `https://api.hodivo.app`         | `akash9568` → `cloudflared` → `coolify-proxy` → `aptus-api` (`:8080`)      | Fastify + Prisma; reads `hodivo-slave-db` + Redis, writes Neon     |
| Sync Worker            | _(internal)_                     | `akash9568` Coolify (`hodivo-sync-worker`, `api.Dockerfile` image)         | Reads Neon `SyncOutbox` / Redis `hodivo:sync:v1`, syncs `slave-db` |
| Backup Server Frontend | `https://aptus.novaraorigin.com` | `akash9568` → `cloudflared` → `coolify-proxy` → `aptus-frontend` (`:3000`) | Calls `http://aptus-api:8080`; keep `INDEXNOW_ENABLED=false`       |

## 2. Request Flow

```text
User Browser (https://hodivo.app)
   │  (Cloudflare DNS: A record, DNS-only → Vercel edge bom1)
   ▼
Vercel Next.js (hodivo-main)
   │
   ├── Static / client-only routes (/typing, /typing/exam, /tools/prepare-file, /how-it-works)
   │     └─▶ Served directly from Vercel global CDN (stays up even if akash9568 is offline)
   │
   └── Dynamic SSR & /api/* routes (/, /jobs/[id], /api/*, /profile, /results, auth)
         └─▶ Next.js rewrite / server fetch → BACKEND_INTERNAL_URL (https://api.hodivo.app)
               │
               ▼
         Cloudflare Edge (api.hodivo.app, Proxied, Bot Fight Mode OFF)
               │
               ▼
         Cloudflare Tunnel (b138891e-cac6-4c03-8e1e-640c19549f18)
               │
               ▼
         cloudflared on akash9568 (/etc/cloudflared/config.yml) → http://localhost:80
               │
               ▼
         coolify-proxy (Traefik) → aptus-api (Fastify :8080) → PostgreSQL
```

## 3. Vercel Configuration (`hodivo-main`)

- **Project:** `mrblackghostts-projects/hodivo-main`
- **Root Directory:** empty / `./` (repo root — **not** `app`)
- **Framework Preset:** `Next.js`
- **Install Command:** `pnpm install --frozen-lockfile --ignore-scripts`
- **Build Command:** `pnpm next:build` (`next build --webpack`, required by [next.config.ts](../next.config.ts#L98-L104))
- **Output Directory:** default (`.next`)

### Environment Variables (Cloud Run & Vercel Production)

| Variable               | Value                                                 | Purpose                                                                                          |
| ---------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `BACKEND_INTERNAL_URL` | `https://api.hodivo.app`                              | Baked into `next.config.ts` `/api/:path*` rewrites at build time and used by SSR loaders         |
| `SITE_URL`             | `https://hodivo.app`                                  | Canonical `<link rel="canonical">`, `robots.txt`, `sitemap.xml`, OpenGraph metadata              |
| `INGEST_TOKEN`         | Same secret as `aptus-api`                            | Authorizes `POST /api/revalidate-jobs` called by `hodivo-sync-worker`                            |
| `INDEXNOW_KEY`         | Matches `aptus-api`/worker                            | Served publicly at `https://hodivo.app/indexnow-key.txt` (`app/indexnow-key.txt/route.ts`)       |
| `INDEXNOW_ENABLED`     | `true` (Prod), `false` (Preview/Dev/Coolify fallback) | Enables `submitIndexNowUrls` only on Production frontends, `aptus-api`, and `hodivo-sync-worker` |

> **Verification files & Dockerfile parity:** Keep `public/ads.txt` (`google.com, pub-5030362193091967, DIRECT, f08c47fec0942fa0`) and `app/indexnow-key.txt/route.ts` intact, and add any new `lib/`, `src/lib/`, or `content/` imports to `deployment/frontend.Dockerfile` (`Cloud Build` and `frontend-image` CI both build from it).

> **Auth note:** Do **not** add `DATABASE_URL`, `BETTER_AUTH_SECRET`, or `GOOGLE_CLIENT_SECRET` to Cloud Run/Vercel frontends. All `/api/auth/*` routes proxy to `aptus-api`, which owns authentication and `BETTER_AUTH_URL`.

## 4. Cloudflare & Tunnel Configuration (`akash9568`)

### DNS (`hodivo.app` zone)

| Type          | Name                     | Target / Value                                                           | Proxy Status             |
| ------------- | ------------------------ | ------------------------------------------------------------------------ | ------------------------ |
| `A` / `CNAME` | `@` (`hodivo.app`)       | Vercel DNS target (`64.29.17.1` / `f5930848bd4279bf.vercel-dns-017.com`) | `DNS only` (grey cloud)  |
| `CNAME`       | `api` (`api.hodivo.app`) | `b138891e-cac6-4c03-8e1e-640c19549f18.cfargotunnel.com`                  | `Proxied` (orange cloud) |

### Cloudflare Security Setting (Critical)

- **Bot Fight Mode** (`hodivo.app` → Security → Bots) **must be OFF** (or skipped via WAF rule for `Hostname equals api.hodivo.app`).
- When Bot Fight Mode was enabled, Cloudflare returned `403` (`cf-mitigated: challenge`) to Vercel's server-to-server `fetch()` requests, causing `/` to show `"Jobs are temporarily unavailable"`.

### Tunnel Ingress (`/etc/cloudflared/config.yml` on `akash9568`)

`cloudflared` runs as a systemd service with `/etc/cloudflared/config.yml`:

```yaml
- hostname: api.hodivo.app
  service: http://localhost:80
```

Validate and restart after any edit:

```bash
sudo cloudflared --config /etc/cloudflared/config.yml tunnel ingress validate
sudo systemctl restart cloudflared
sudo systemctl status cloudflared --no-pager
```

## 5. Coolify Configuration (`aptus-api`)

- **Resource:** `aptus-api` (`pzvqgrcr4r2ruzfxi6mqjq2b`, container port `8080`)
- **Domain entry:** Protocol `http`, Domain `api.hodivo.app`, Port `8080`
- Keep `aptus-frontend` (`yjkbdsihlnbpy1xnauk2890e`) untouched on `aptus.novaraorigin.com` as a direct server fallback. Both frontends share `aptus-api` and PostgreSQL simultaneously.

## 6. Performance & Capacity Notes

- **Before (7-day Cloudflare Analytics on self-hosted frontend via tunnel):**
  - Origin response time: `p50 = 890 ms`, `p75 = 1 s`, `p95 = 3.9 s`, `p99 = 6.2 s`
  - Origin TCP/TLS connection breakdown: `232 ms` TCP + `229 ms` TLS + `887 ms` Response Wait
  - Core Web Vitals (P75): LCP `2,156 ms` (`23.08%` Poor), INP `416 ms`, CLS `0.089`
- **After (Vercel `bom1` edge + `api.hodivo.app`):**
  - Live `/` SSR measured `461 ms` TTFB / `488 ms` total
  - Static routes (`/typing`, `/typing/exam`, `/tools/prepare-file`, `/how-it-works`) and `/share-image` assets serve globally from Vercel's CDN without hitting the tunnel
  - `next.config.ts` sets `Cache-Control: public, max-age=0, s-maxage=86400, stale-while-revalidate=604800, stale-if-error=604800` on `/tools/:path*`, `/typing`, and `/typing/:path*` so CDN edges cache the HTML shells for 24h (and serve stale for up to 7 days during revalidation or origin outages), while browsers always revalidate (`max-age=0`) and `/api/typing/*` passage endpoints remain `no-store`.
- **Scaling bottleneck:** Dynamic API/DB endpoints (`/api/match`, `/api/auth/*`, uncached `/jobs/[id]`) still funnel through one `cloudflared` tunnel, one `aptus-api` container, and one PostgreSQL instance. To handle viral spikes, add a Cloudflare Cache Rule for public `GET /api/jobs*` and/or move `aptus-api` + Neon Postgres to an always-on cloud VM.

## 7. Caching Rules, Route Inventory & Skeleton Sizing

### Rule for public shareable routes

- **Public, shareable catalogues must declare an explicit cache lifetime** (`export const revalidate = <seconds>` + `fetch(..., { next: { revalidate: <seconds> } })`, plus `generateStaticParams() { return []; }` on dynamic segments).
- **Justify every dynamic opt-out:** Before adding `await connection()`, `cache: 'no-store'`, or `export const dynamic = 'force-dynamic'`, verify whether the rendered HTML actually differs per request or per user and what freshness SLA the page needs (e.g., query-string archives, real-time attempt deadlines, or cookie-gated responses). Never opt a shared public catalogue out of ISR just to read unpersonalized backend JSON.

### Public vs. private route inventory

| Route / Endpoint                                                   | Response scope                                   | Cache policy                                                                                                               | What invalidates it                                                                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/mock-tests`, `/mock-tests/[examKey]`                             | Public shareable HTML                            | ISR `revalidate = 21600` (6h); `next: { revalidate: 21600 }`                                                               | `POST /api/revalidate-jobs?scope=mock-tests[&examKey=...]` (called after commit by `POST /api/admin/import-mock-tests` and `scripts/import-mock-tests.ts`) |
| `/papers`, `/papers/[examKey]`, `/papers/[examKey]/[paperSlug]`    | Public shareable HTML                            | ISR `revalidate = 28800` (8h); `next: { revalidate: 28800 }`; Redis (`public-papers-cache.ts`) on API                      | `POST /api/revalidate-jobs?scope=papers[&examKey=...][&paperSlug=...]` (from `sync-worker.ts`)                                                             |
| `/jobs/[id]`                                                       | Public shareable HTML                            | ISR `revalidate = 3600` (1h); `next: { revalidate: 3600 }`                                                                 | `POST /api/revalidate-jobs?jobId=<id>`                                                                                                                     |
| `/exam-updates/[slug]`                                             | Public shareable HTML                            | ISR `revalidate = 28800` (8h)                                                                                              | Expiry (`28800`s)                                                                                                                                          |
| `/tools/:path*`, `/typing`, `/typing/:path*`, `/privacy`, `/terms` | Public HTML shells                               | `next.config.ts` `s-maxage=86400` (`stale-while-revalidate=604800`)                                                        | Next deployment / TTL expiry                                                                                                                               |
| `/`, `/jobs`, `/jobs/hub/[slug]`, `/exam-updates`                  | Query-parameterized public listings              | Dynamic route (`force-dynamic` / `searchParams`) with server cache (`jobs-server-cache.ts`, `7200`s default) for job pages | `POST /api/revalidate-jobs` bulk invalidation + warming                                                                                                    |
| `/mock-tests/[examKey]/[setSlug]`                                  | Session-gated HTML (`isSignedIn()` cookie check) | Dynamic `await connection()` + `cache: 'no-store'` (uncached)                                                              | Live per request                                                                                                                                           |
| `/profile`, `/results`, `/saved`, `/admin/*`                       | Private / workspace UI                           | `force-dynamic` / `revalidate = 0` + `Cache-Control: private, no-store` (`next.config.ts`)                                 | Live per request                                                                                                                                           |
| `/api/auth/*`, `/api/mock-tests/_/_/start                          | answer                                           | attempt                                                                                                                    | submit                                                                                                                                                     | retry`, `/api/admin/*` | Auth & user attempt endpoints | `Cache-Control: no-store` (`requireSession` / `requireIngestToken`) | Live per request |

### Cloudflare edge rule scope for `/mock-tests`

- Scope any Cloudflare Cache Rule strictly to **HTML document navigations** on `/mock-tests` and single-segment `/mock-tests/<examKey>` (for example matching `/mock-tests` or `/^\/mock-tests\/[a-z0-9-]+$/`, NOT `/mock-tests/<examKey>/<setSlug>` and NOT `/api/*`).
- Bypass or separate cache keys when Next.js client-navigation headers or query parameters are present (`rsc` header or `_rsc` query param) so App Router `<Link>` transitions never receive cached HTML instead of an RSC payload.
- Do **not** cache `/mock-tests/<examKey>/<setSlug>` or `/api/mock-tests/*/*/start|answer|attempt|submit|retry` at Cloudflare.

### First-viewport loading skeletons

- Size `loading.tsx` skeletons to match **roughly one first viewport** at both mobile and desktop breakpoints without vertical bloat or layout jump.
- Reuse shared `job-list-skeleton.module.css` bar styles alongside the route's own grid/card classes (`setGrid`/`setCard`, `hubGrid`/`card` + `paperPlaceholder`, `topicGrid`/`topicCard`), matching loaded card heights (`min-height: 11rem` for `.skeletonCard`, `min-height: 5rem` for `.paperPlaceholder`) and hiding extra cards below breakpoints with higher-specificity grid child selectors so desktop fills 2–3 columns while mobile shows 2–3 stacked items.

## 8. Verification Commands

```bash
# 1. Backend API through Cloudflare Tunnel
curl -i https://api.hodivo.app/health
curl -i "https://api.hodivo.app/api/jobs?page=1&pageSize=1"

# 2. Vercel frontend + /api rewrite + SEO canonical
curl -i https://hodivo.app/
curl -sS https://hodivo.app/ | grep -o '<link rel="canonical"[^>]*>'
curl -sS https://hodivo.app/robots.txt | head -n 10
curl -i "https://hodivo.app/api/jobs?page=1&pageSize=1"
```

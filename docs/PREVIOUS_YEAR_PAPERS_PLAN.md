# Previous Year Papers & Official Answer Keys — Plan & Frozen Contract

- **Branch:** `feat/previous-year-papers` (worktree `/Users/mrblackghost/Work/Projects/aptus-previous-year-papers`)
- **Baseline commit:** `9374c4f` (`origin/main`, PR #93)
- **Status:** Research complete · Contract ready for freeze before orchestrator launch

---

## 1. Core Architecture (Neon-Zero + R2 + Mobile-First)

```mermaid
flowchart LR
  AI["Research JSON / Auto-Worker<br/>(examKey + paperUrl + answerKeyUrl)"] --> Import["Import Script (Mac / VPS)<br/>1. SHA-256 skip check<br/>2. Smart compress + qpdf --linearize<br/>3. Upload to R2 (files.hodivo.app)"]
  Import --> API["POST /api/admin/import-papers<br/>(+ optional examKey in import-jobs)"]
  API --> Neon[("Neon Master<br/>(Writes only)")]
  Neon -- "SyncOutbox (EXAM_PAPER / SOURCE)<br/>hodivo:sync:v1" --> Worker["sync-worker"]
  Worker --> Slave[("VPS slave-db + redis-public<br/>(Public reads = 0 Neon reads)")]
  Slave --> Web["Next.js /papers/* &amp; /jobs/[id]<br/>pdf.js Canvas (206 Range streaming)"]
  R2["Cloudflare R2 (files.hodivo.app)"] -- "Range: bytes=... (CORS)" --> Web
```

---

## 2. Live Official Source Audit (Why R2 + Compression Matters)

| Source Tested                | Papers Available                                   | Answer Keys Available                                            | Direct `<iframe>` Allowed?                                            | Real File Sizes                                 |
| :--------------------------- | :------------------------------------------------- | :--------------------------------------------------------------- | :-------------------------------------------------------------------- | :---------------------------------------------- |
| **UPSC (`www.upsc.gov.in`)** | NDA 2012–2026 (`"Permanent"`)                      | Recent cycles only — **expires** (`availableUpTo`, e.g. 60 days) | PDF `/uploads/*` allows; HTML pages block                             | Papers: **19.6–37.9 MB** · Keys: **351–410 KB** |
| **JKSSB (`jkssb.nic.in`)**   | `QP.html` 2021–2026 (Driver, Field Asst, Lab Tech) | Rolling in `Whatsnew.html` (scrolls off over time)               | **Blocked** (`X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`) | `SET-A DRIVER.pdf`: **15.7 MB**                 |

- **Rule:** Mirror verified official PDFs to **Cloudflare R2** (`files.hodivo.app`) so answer keys never expire, JKSSB previews work, and your VPS serves **0 PDF bytes**.
- **Cloudflare R2 Free Tier:** 10 GB storage/mo + 10M Class B reads/mo + 1M Class A writes/mo + **\$0 egress forever** (card on file required; use custom domain `files.hodivo.app` for CDN caching).

---

## 3. PDF Compression & Mobile Preview (`Android` / `iPhone` / `PC`)

### Smart Compression Pipeline (Run on Mac/VPS, Never Vercel)

1. **Digital / small PDFs (`< 2 MB`, e.g., Answer Keys):** Run **`qpdf --linearize` only** (0 quality loss).
2. **Large scanned PDFs (`>= 2 MB`, e.g., 15–38 MB Question Papers):**
   - B&W text scans: `ocrmypdf --optimize 3 --jbig2-lossless` + `qpdf --linearize` (**never lossy JBIG2**, which can misread digits like `6` vs `8`).
   - Scans with color diagrams/maps: Ghostscript `-dPDFSETTINGS=/ebook` (150 DPI) + `qpdf --linearize`.
   - **Guard:** Always keep the smaller of original vs. compressed (`~1.5–3 MB` avg → **~5,000 PDFs fit in 10 GB free R2**).
3. **No hidden HTML text:** Keep the OCR text layer inside the PDF (for Ctrl+F); render **visible** exam facts & 3–5 sample questions in HTML for SEO.

### Why `pdf.js` Canvas + `qpdf --linearize` Works on Every Phone

- `<iframe src="...pdf">` breaks on **Android Chrome** (forces download / blank box) and **iPhone Safari** (often stuck on Page 1).
- `qpdf --linearize` puts Page 1 + the page index at byte 0 ("Fast Web View").
- Initializing `pdf.js` with **`{ disableStream: true, disableAutoFetch: true }`** fetches only visible pages via HTTP `206 Partial Content`.
- **Mandatory R2 Bucket CORS Policy** (required for cross-origin `pdf.js` Range requests from `hodivo.app` to `files.hodivo.app`):
  - `AllowedOrigins`: `["https://hodivo.app", "http://localhost:3000"]`
  - `AllowedMethods`: `["GET", "HEAD"]`
  - `AllowedHeaders`: `["Range", "Content-Type"]`
  - `ExposeHeaders`: `["Content-Length", "Content-Range", "Accept-Ranges", "ETag"]`

---

## 4. Ponytail Reuse Map (Reuse First — Do Not Recreate)

| Need                      | Existing File & Symbol to Reuse                                                                                | Change Required                                                                           |
| :------------------------ | :------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| **Slug normalization**    | `src/lib/job-slug.ts` (`slugifyTitle`)                                                                         | Extract shared `slugifySegment()` helper for `examKey` & `paperSlug`                      |
| **Master/Slave DB split** | `src/db.ts` (`prisma`, `prismaRead`)                                                                           | Use `prisma` for paper writes, `prismaRead` for public `/api/papers*`                     |
| **Event-driven sync**     | `src/lib/sync-outbox.ts`, `src/lib/sync-queue.ts`, `src/worker/sync-worker.ts`                                 | Add `'EXAM_PAPER'` to `SyncEntityType` (`hodivo:sync:v1`)                                 |
| **Redis read cache**      | `src/lib/public-jobs-cache.ts` (`createPublicJobsCache` pattern)                                               | Mirror `withDeadline` + revision key pattern for `hodivo:papers:*`                        |
| **Admin auth & batching** | `src/auth/require-ingest-token.ts` (`requireIngestToken`), `src/routes/import-jobs.ts`                         | Reuse `requireIngestToken` + `Idempotency-Key` validation                                 |
| **Job importer**          | `scripts/import-researched-jobs.mjs`, `src/lib/researched-jobs-validation.ts`                                  | Accept optional `examKey` on posts (nullable; partial updates never wipe existing fields) |
| **SEO metadata & origin** | `components/jobs/job-sharing.ts` (`publicPageMetadata`, `trustedPublicOrigin`)                                 | Reuse for `/papers`, `/papers/[examKey]`, `/papers/[examKey]/[slug]`                      |
| **Sitemap & Footer**      | `app/sitemap.ts` (`buildSitemapEntries`), `components/layout/footer.tsx` (`FOOTER_COLUMNS`)                    | Include populated `/papers/*` URLs only; add `/papers` link to `FOOTER_COLUMNS`           |
| **Job detail section**    | `components/jobs/job-detail-section.tsx` (`JobDetailSection`), `components/jobs/historical-cutoffs-card.tsx`   | Match card/section UI; hide card when `papers.length === 0`                               |
| **Mobile PDF.js assets**  | `lib/prepare-file/vendor.ts` (`loadVendorScript`, `vendorRoot`), `public/prepare-file/210e2c2ef75fe79d/pdfjs/` | Reuse existing `pdf.min.js` + `pdf.worker.min.js` for the mobile canvas reader            |

---

## 5. Frozen Data & API Contract

### A. Prisma Schema Additions (`prisma/schema.prisma`)

- **`Post`:** add `examKey String?` + `@@index([examKey])` (e.g., `"upsc-nda"`, `"jkssb-driver"`, `"ssc-chsl"`).
- **`AnswerKeyStatus` enum:** `NONE | PROVISIONAL | FINAL`.
- **`ExamPaper` model:**
  - `id String @id @default(cuid())`
  - `examKey String` (indexed; matches `Post.examKey`)
  - `slug String` (e.g., `"2026-nda-1-mathematics-paper-answer-key"`; `@@unique([examKey, slug])`)
  - `examName String` (e.g., `"UPSC NDA & NA"`)
  - `title String` (e.g., `"NDA & NA (I) 2026 Mathematics"`)
  - `year Int`
  - `stageOrPaper String?` (e.g., `"Tier-1"`, `"Paper-I Mathematics"`, `"Set-A"`)
  - `language String?` (e.g., `"English / Hindi"`)
  - `questionCount Int?`, `durationMinutes Int?`, `maxMarks Int?`
  - `questionPaperR2Url String?`, `questionPaperOfficialUrl String?`, `questionPaperHash String?`, `questionPaperSizeBytes Int?`
  - `answerKeyR2Url String?`, `answerKeyOfficialUrl String?`, `answerKeyHash String?`, `answerKeySizeBytes Int?`, `answerKeyStatus AnswerKeyStatus @default(NONE)`
  - `previewQuestions Json?` (3–5 verified sample questions/topics rendered visibly in HTML)
  - `autoCheckEnabled Boolean @default(true)` (auto-flips `false` once `questionPaperR2Url` + `answerKeyStatus == 'FINAL'`)
  - `isPublished Boolean @default(true)`
  - `createdAt DateTime @default(now())`, `updatedAt DateTime @updatedAt`
- **`ExamPaperCacheRevision`:** singleton revision UUID table bumped by `slave-db` trigger (matching `JobsListingRevision`).

### B. Endpoints & Upsert / Partial-Update Semantics

1. **`POST /api/admin/import-papers`** (protected by `requireIngestToken` + `Idempotency-Key`):
   - Upserts by `(examKey, slug)`.
   - **Merge-safe updates:** Omitted/`null` optional fields never overwrite existing stored values (e.g., updating `answerKeyR2Url` weeks later leaves `questionPaperR2Url` untouched).
   - **Hash-skip:** If incoming `questionPaperHash` / `answerKeyHash` matches stored hash, skip DB write & `SyncOutbox`.
   - Writes `SyncOutbox` (`entityType: 'EXAM_PAPER'`, `entityId: paper.id`) inside the same Neon transaction.
2. **Public Reads (strictly `prismaRead` + `redis-public`, 0 Neon reads):**
   - `GET /api/papers` → populated exam hubs (`examKey`, `examName`, `paperCount`, `latestYear`)
   - `GET /api/papers/:examKey` → all published papers for that `examKey` + linked active/recent jobs
   - `GET /api/papers/:examKey/:slug` → full paper + answer key URLs, visible `previewQuestions`, and related jobs
   - `GET /api/jobs/:id` → includes `papers` array (matched by `Post.examKey`, empty `[]` if unset/none)

### C. SEO & URL Guardrails

- **Clean URLs:** `/papers` · `/papers/[examKey]` · `/papers/[examKey]/[paperSlug]` (unified Question Paper + Answer Key tabs on one URL).
- **Anti-Soft-404:** Empty `/papers/[examKey]` returns `noindex, follow` and is omitted from `app/sitemap.ts`; unknown slugs return `404`.
- **Job Detail (`/jobs/[id]`):** Show `"Previous year papers"` card + `ON THIS PAGE` link **only** when `papers.length > 0`.

---

## 6. Orchestrator Execution Lanes (Start After Freeze)

| Lane                                  | Scope                                                                                                                                                   | Key Acceptance Checks                                                                                     |
| :------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------- |
| **Lane 1: Backend + DB + Sync**       | Prisma migration (Neon + `slave-db`), `SyncOutbox` (`EXAM_PAPER`), `POST /api/admin/import-papers`, `Post.examKey` in `import-jobs`, `GET /api/papers*` | Idempotency, merge-safe partial update, hash-skip, `prismaRead`-only reads, `pnpm typecheck && pnpm lint` |
| **Lane 2: R2 + Compression + Script** | R2 CORS config (`files.hodivo.app`), smart `qpdf`/`ocrmypdf`/`gs` helper + hash check + R2 uploader + paper import CLI                                  | `< 2 MB` uses `--linearize` only; `>= 2 MB` stays smaller than input; `qpdf --check` confirms linearized  |
| **Lane 3: Frontend + `pdf.js` + SEO** | `/papers/*` SSR pages, `pdf.js` canvas viewer (`disableStream: true, disableAutoFetch: true`), Job Detail card, `sitemap.ts`, `footer.tsx`              | Mobile Chrome/Safari & desktop canvas tests, `noindex` on 0-paper hub, `sitemap` excludes empty hubs      |

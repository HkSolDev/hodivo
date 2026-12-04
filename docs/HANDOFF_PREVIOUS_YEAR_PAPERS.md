# Handoff: Previous Year Papers & Official Answer Keys (`feat/previous-year-papers`)

**Worktree:** `/Users/mrblackghost/Work/Projects/aptus-previous-year-papers`
**Branch:** `feat/previous-year-papers` (branched from `origin/main` `9374c4f`)
**Do NOT modify:** `/Users/mrblackghost/Work/Projects/aptus-next` (holds unrelated local edits)
**Master Plan & Contract:** `docs/PREVIOUS_YEAR_PAPERS_PLAN.md`

---

## 1. What Is Already Implemented on Disk

All 5 implementation milestones (M1–M5) and E2E scaffolding (M6) are written on disk:

- **M1 — Slug, Prisma Schema & Dual-DB Migration (Verified PASS):**
  - `src/lib/job-slug.ts` (`slugifySegment()`), `prisma/schema.prisma` (`Post.examKey`, `AnswerKeyStatus`, `ExamPaper`, `ExamPaperCacheRevision`)
  - `prisma/migrations/20261203100000_add_previous_year_papers/`
  - Tests: `scripts/job-slug.test.ts`, `scripts/exam-paper-schema.test.ts`
- **M2 — Sync Pipeline & Admin Import APIs:**
  - `src/lib/sync-outbox.ts`, `src/lib/sync-queue.ts`, `src/worker/sync-worker.ts`, `src/routes/sync-retry.ts`
  - `src/lib/exam-papers-importer.ts`, `src/routes/import-papers.ts`, `src/app.ts`
  - `src/lib/researched-jobs-importer.ts`, `src/lib/researched-jobs-validation.ts`, `scripts/import-researched-jobs.mjs`
  - `app/api/revalidate-jobs/route.ts`, `src/lib/notify-jobs-revalidation.ts`
  - Tests: `scripts/sync-exam-paper.test.ts`, `scripts/import-papers-api.test.ts`, `scripts/import-jobs.test.ts`
- **M3 — Public Read APIs & Redis Cache (`prismaRead` only, 0 Neon reads):**
  - `src/lib/public-papers.ts`, `src/lib/public-papers-cache.ts`, `src/routes/papers.ts`
  - `src/lib/public-jobs.ts`, `src/lib/public-jobs-cache.ts` (`papers` on `GET /api/jobs/:id`)
  - Tests: `scripts/public-papers-api.test.ts`
- **M4 — R2 CORS, Smart PDF Compression & Paper Import CLI:**
  - `deployment/r2-cors.json` (`files.hodivo.app` CORS with `Range` + `ExposeHeaders`)
  - `src/lib/pdf-compression.ts`, `src/lib/r2-client.ts`, `scripts/import-papers.mjs`
  - Tests: `scripts/r2-cors.test.ts`, `scripts/pdf-compression.test.ts`, `scripts/r2-client.test.ts`, `scripts/import-papers-cli.test.ts`
- **M5 — Frontend SSR, Mobile `pdf.js` Viewer, Job Detail Card & SEO:**
  - `app/papers/`, `components/papers/`
  - `components/jobs/job-detail-content.tsx`, `app/sitemap.ts`, `components/layout/footer.tsx`
  - Tests: `tests/papers-frontend.test.ts`
- **M6 — E2E Harness:**
  - `tests/e2e/` (HTTP 206 Range PDF server, local fixtures, Next harness)

---

## 2. What the Next AI Should Do First (Exact Verification Commands)

Run these inside `/Users/mrblackghost/Work/Projects/aptus-previous-year-papers` and fix any remaining failures:

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm check:contracts
pnpm test:web
```

### Key Guardrails to Verify Before Finishing

1. **Zero Neon reads on public routes:** `GET /api/papers*` and `GET /api/jobs/:id` must use `prismaRead` + Redis only.
2. **Mobile `pdf.js` streaming:** Viewer must initialize `pdf.js` with `{ disableStream: true, disableAutoFetch: true }` using existing `lib/prepare-file/vendor.ts` assets (`public/prepare-file/210e2c2ef75fe79d/pdfjs/`), and pass Playwright mobile + desktop tests against the local HTTP 206 Range server.
3. **Smart PDF compression:** `< 2 MB` uses `qpdf --linearize` only; `>= 2 MB` uses lossless JBIG2 (`ocrmypdf`) or Ghostscript `/ebook` + `--linearize` (never lossy JBIG2; keep original if output isn't smaller). (`qpdf`, `ocrmypdf`, and `gs` are installed via Homebrew.)
4. **SEO invariants (`docs/SEO_ARCHITECTURE.md`):** Empty `/papers/[examKey]` → `noindex, follow` and excluded from `app/sitemap.ts`; unknown slugs → `404`; Job Detail `"Previous year papers"` card + `ON THIS PAGE` link rendered **only** when `papers.length > 0`; `FOOTER_COLUMNS` includes `/papers`.
5. **Safety:** Do **not** mutate live Neon/VPS DBs or live Cloudflare R2 (`files.hodivo.app`), and do **not** merge or push without explicit user approval.
6. **Known worktree note:** `services/ai/.venv/bin/python` is not symlinked in this worktree (only in `aptus-next`), which can affect Python-based contract tests in `pnpm check:contracts` if not symlinked.

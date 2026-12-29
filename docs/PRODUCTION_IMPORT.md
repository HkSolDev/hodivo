# Production Import Workflow (Jobs, Exam Updates & Papers)

Use Hodivo's authenticated HTTP import endpoints (`Authorization: Bearer $INGEST_TOKEN`) with zero SSH and zero direct database writes. Load credentials with `node --env-file=.env` without printing `.env`.

## 1. Check Hodivo's Public API First

Before importing, check whether the job, exam update, or paper hub already exists so identities (`slug`, `examKey`, `sourceItemKey`) are preserved:

```sh
curl -sS "https://api.hodivo.app/api/jobs?q=<query>"
curl -sS "https://api.hodivo.app/api/papers"
curl -sS "https://api.hodivo.app/api/exam-updates?q=<query>&includeArchived=true"
```

## 2. Import or Patch Jobs (`POST /api/admin/import-jobs`)

```sh
node --import tsx --no-network-family-autoselection --env-file=.env \
  scripts/import-researched-jobs.mjs jobs.json --http https://api.hodivo.app
```

- **New recruitments:** Supply verified `source` (official URLs only), `posts[]` (`officialPostedDate`, `applicationLastDate`, `locations`, `employment_type`, `pay`, `minAge`/`maxAge`, `fee_rules`, `examKey`), and `papers: []` when no official paper PDFs are verified.
- **Fast targeted patches (age limit, fees, category relaxation, `examKey`, syllabus, cutoffs):** Include `targetSlug` (or `targetPostId`) on the post entry. The API resolves that exact existing post directly, bypassing `multiple_notice_matches` ambiguity and stub-post checks while overwriting only the supplied non-null fields and syncing `slave-db` via `SyncOutbox`.

```json
[
  {
    "source": {
      "name": "Bank of Baroda",
      "url": "https://bankofbaroda.bank.in/"
    },
    "posts": [
      {
        "targetSlug": "bank-of-baroda-contractual-professionals-recruitment-2026-3cnn3qx1",
        "postName": "Bank of Baroda Contractual Professionals Recruitment 2026",
        "minAge": 23,
        "maxAge": 50,
        "reviewedDetails": {
          "fee_rules": [
            {
              "categories": ["General", "EWS", "OBC"],
              "amount": 850,
              "currency": "INR"
            },
            {
              "categories": ["SC", "ST", "PwBD", "Women"],
              "amount": 175,
              "currency": "INR"
            }
          ]
        }
      }
    ]
  }
]
```

### Correcting a published job

To rename a job, replace a link or clear a wrong value, use
`PATCH /api/admin/jobs/:slug`, not the import: see
[ADMIN_JOB_EDIT_API.md](ADMIN_JOB_EDIT_API.md).

## 3. Import Exam Updates (`POST /api/admin/import-exam-updates`)

Submit `{"updates": [...]}` with `Authorization: Bearer $INGEST_TOKEN` and a deterministic `Idempotency-Key` header. Reuse known `identityKey`, `slug`, and `sourceItemKey` values when updating an existing notice.

## 4. Import Previous-Year Papers & PDF Compression Preflight (10 GB R2 Budget)

Cloudflare R2 has a 10 GB free-tier budget. Only upload direct official `.pdf` files (never coaching/aggregator links or HTML archive pages).

### Standard one-pass import

```sh
node --import tsx --no-network-family-autoselection --env-file=.env \
  scripts/import-papers.mjs papers.json --http https://api.hodivo.app
```

- `< 2 MiB`: linearized with `qpdf`.
- `>= 2 MiB`: compressed with `ocrmypdf --optimize 3 --skip-text` (or Ghostscript `/ebook` with `--color`) and linearized with `qpdf`.
- Matching `sourceSha256` on R2 skips compression and upload automatically.

### Preflight for large image scans (`>= 2 MiB`)

1. Download each official PDF once and record original bytes.
2. Compare original, lossless `qpdf --linearize`, default `compressPdfBuffer`, and (for large image scans) a 150 DPI Ghostscript pass (`-dPDFSETTINGS=/ebook -dColorImageResolution=150 -dGrayImageResolution=150 -dMonoImageResolution=150` + `qpdf --linearize`).
3. Keep the smallest candidate that passes:
   - `qpdf --check` valid and linearized
   - Exact page-count match
   - Preserved text layer (where source has selectable text)
   - Readable sample renders (first, middle, last page)
4. Pass the reviewed local file via `questionPaperLocalPath` / `answerKeyLocalPath` together with `--precompressed` (or `"precompressed": true` on the item) so `import-papers.mjs` uploads the verified copy directly without running `ocrmypdf` a second time:

```sh
node --import tsx --no-network-family-autoselection --env-file=.env \
  scripts/import-papers.mjs papers.json --http https://api.hodivo.app --precompressed
```

5. After publishing, verify that `questionPaperSizeBytes` from `GET https://api.hodivo.app/api/papers/<examKey>` matches `Content-Length` from `HEAD https://files.hodivo.app/papers/<examKey>/<slug>-question-paper.pdf`.

## 5. Research & Import Prompt Alignment Rules

To keep research-to-production imports fast (~1–2 minutes instead of re-reconciling duplicates and bad links):

1. **Deduplicate against live APIs before emitting JSON:** Check `GET /api/jobs?q=...`, `GET /api/papers`, and `GET /api/exam-updates?q=...&includeArchived=true`. The archive flag includes older published notices in the lookup. Reuse existing `examKey`, `slug`, `identityKey`, and `sourceItemKey` values where available.
2. **Use `targetSlug` for corrections/patches:** When fixing age limits, fees, `examKey`, cutoffs, or `reviewedDetails` on an existing job, emit `"targetSlug": "<existing-slug>"` on the post instead of relying on source/advertisement matching.
3. **Strict PDF rule for `papers[]`:** Only emit direct official `.pdf` URLs in `questionPaperOfficialUrl` and `answerKeyOfficialUrl` (never coaching sites or HTML index pages). Use `"papers": []` when no verified official PDF exists.
4. **R2 10 GB free-tier discipline:** Prefer the smallest valid, linearized copy that preserves page count, text layer, and readable sample renders, and pass `--precompressed` once preflight verification has already produced that local file.

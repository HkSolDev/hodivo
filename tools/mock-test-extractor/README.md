# Mock Test Extractor (Slice 2A)

Offline CLI tools for rendering official exam PDFs, merging official answer
keys, cropping diagram bounding boxes to lossless PNG/WebP images, and producing
a self-contained HTML review sheet.

Slice 2A performs zero LLM calls and incurs zero API spend. Automated draft
extraction (`parse.py`) is planned for Slice 2B.

## Setup

Create the local Python 3.12 environment with `uv` and install the pinned
dependencies:

```bash
uv venv tools/mock-test-extractor/.venv --python 3.12
uv pip install --python tools/mock-test-extractor/.venv/bin/python \
  pdfplumber==0.11.10 \
  pypdfium2==5.14.0 \
  pillow==12.3.0 \
  httpx==0.28.1 \
  pydantic==2.14.1
```

## Workflow

### 1. Render PDF pages and extract text

```bash
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/render.py \
  --pdf path/to/question-paper.pdf \
  --out work/gate-ee-2020-extractor-test \
  --dpi 200 \
  --answer-key-pdf path/to/official-answer-key.pdf
```

Outputs:

- `work/<paper>/pages/page-001.png` (pure white RGB PNG, no alpha channel)
- `work/<paper>/pages/page-001.txt` (selectable text extracted via `pdfplumber`)
- `work/<paper>/manifest.json` (`pdfSha256`, `dpi`, `pageCount`, and per-page
  dimensions and character counts)
- `work/<paper>/answer-key/` (when `--answer-key-pdf` is supplied)

### 2. Merge an official answer key

Only `answer_key.py` assigns `official_final` or `official_provisional`
provenance. Invalid or non-MCQ entries (`mta`, `dropped`, `or`, `nat`, or
`key_mismatch`) move into `excludedQuestions` so importable counts stay
reconciled.

```bash
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/answer_key.py \
  --draft work/gate-ee-2020-extractor-test/draft.json \
  --key work/gate-ee-2020-extractor-test/answer-key.json \
  --out work/gate-ee-2020-extractor-test/merged.json
```

### 3. Crop diagrams and build `review.html`

```bash
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/crop.py \
  --draft work/gate-ee-2020-extractor-test/merged.json \
  --work-dir work/gate-ee-2020-extractor-test \
  --out work/gate-ee-2020-extractor-test/cropped.json \
  --review-html work/gate-ee-2020-extractor-test/review.html \
  --format auto \
  --max-question-width 1040 \
  --max-option-width 640
```

Key behaviors:

- Converts normalized `[ymin, xmin, ymax, xmax]` boxes (`0..1000`) to pixels,
  expands by `paddingPx`, rejects degenerate crops smaller than `8px`, trims
  near-white borders (`autoTrim`, threshold `245`), and restores an `8px` quiet
  white margin.
- Vertically stitches multiple boxes on a single question or option (`12px` gap)
  and flags `multi_figure_stitched` in `needsReview`.
- Downscales wide crops proportionally to 2× HiDPI caps without upscaling
  (`--max-question-width 1040`, `--max-option-width 640`; pass `0` to disable).
- Encodes lossless output with `--format auto|png|webp` (default `auto`, picking
  the strictly smaller buffer of maximum-compression PNG vs lossless WebP) under
  `crops/q<num>-diagram.<ext>` and `crops/q<num>-opt-<optId>.<ext>`.
- Omits `diagramCropPath`, `diagramUrl`, `diagramAlt`, and `diagrams` on plain
  text-only options in `cropped.json`.
- Escapes all dynamic content in `review.html`, displays per-crop KB size and
  format badges plus total diagram KB in the summary banner, and provides filter
  buttons for `All`, `Needs Review`, `With Diagrams`, and `Excluded`.

### 4. Upload crops (`upload.ts`)

Use the companion TypeScript uploader (`tools/mock-test-extractor/upload.ts`)
only after reviewing `review.html`:

```bash
# Validate cropped.json and diagram files without uploading or posting.
pnpm exec tsx tools/mock-test-extractor/upload.ts \
  --input work/gate-ee-2020-extractor-test/cropped.json \
  --dry-run
```

- Start with `--dry-run` to validate relative `diagramCropPath` entries and
  asset sizes without writing to object storage or calling the import API.
- For local integration checks, pass `--upload-r2` with a loopback R2-compatible
  endpoint and/or `--post` against a loopback `--import-url` (defaults to
  `http://127.0.0.1:8081`).
- Non-loopback production targets require the explicit `--confirm-production`
  flag. Always validate end-to-end with a scratch `sourcePaperId` such as
  `gate-ee-2020-extractor-test` before targeting a live paper ID.
- Pass `--allow-flagged` only after manually verifying questions that carry
  blocking `needsReview` flags.

## Offline Tests

Run the synthetic `unittest` suite locally (zero network or LLM calls):

```bash
tools/mock-test-extractor/.venv/bin/python \
  -m unittest discover -s tools/mock-test-extractor/tests -v
```

Note: `.github/workflows/ci.yml` does not run
`tools/mock-test-extractor/tests/` yet, so run this suite locally whenever you
modify the extractor.

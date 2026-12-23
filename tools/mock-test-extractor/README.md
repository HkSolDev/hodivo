# Mock Test Extractor (Slices 2A–2B)

> **AI assistants:** Read [`AGENTS.md`](./AGENTS.md) for extraction rules, edge
> cases, the hybrid Vision fallback prompt, and failure recovery before running
> or modifying this pipeline.

Offline CLI tools for rendering official exam PDFs, generating optional Gemini
Vision draft JSON (`parse.py`), merging official answer keys, cropping diagram
bounding boxes to lossless PNG/WebP images, and producing a self-contained HTML
review sheet.

`render.py`, `answer_key.py`, `crop.py`, and `upload.ts` remain zero-LLM offline
tools. Only `parse.py` calls Gemini Vision when invoked without `--dry-run`,
`--dump-prompt`, or `--validate-draft`.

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

### 1b. Generate draft JSON (`parse.py`)

`parse.py` converts rendered pages into a validated `DraftPaper` JSON using
Gemini Vision (`services/ai/providers/gemini.py`):

- Model selection uses `GEMINI_VISION_MODEL` (default `gemini-3.8-flash`) and
  never inherits `LLM_MODEL`.
- Reads keys from `GEMINI_API_KEYS` (or `GEMINI_API_KEY` / `GEMINI_API_KEY_*`)
  with automatic rotation on HTTP 429 / `RESOURCE_EXHAUSTED`.

```bash
# Preflight page count, resolved model, and request estimate (zero API calls).
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/parse.py \
  --work-dir work/gate-ee-2020-extractor-test \
  --meta work/gate-ee-2020-extractor-test/meta.json \
  --pages 1-5 \
  --max-pages 20 \
  --dry-run

# Run Gemini Vision extraction into draft.json (fast transcribe-only mode).
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/parse.py \
  --work-dir work/gate-ee-2020-extractor-test \
  --meta work/gate-ee-2020-extractor-test/meta.json \
  --out work/gate-ee-2020-extractor-test/draft.json \
  --pages 1-5 \
  --max-pages 20 \
  --extract-only \
  --timeout 45 \
  --temperature 0.0 \
  --thinking-budget 0 \
  --max-edge 1600 \
  --jpeg-quality 85
```

Optional speedup and transport flags on `parse.py`:

- `--extract-only`: transcribe questions only (omits answers and explanations from the prompt and schema; works with `--dump-prompt`).
- `--timeout <sec>`: per-page Gemini HTTP timeout (default `45`, must be `>= 1`).
- `--temperature <float>`: sampling temperature (default `0.0`).
- `--thinking-budget <int>`: Gemini `thinkingBudget` (default `0`; `-1` omits `thinkingConfig`).
- `--force-ipv4`: bind Gemini HTTP client to IPv4 (`0.0.0.0`).
- `--max-edge <px>` / `--jpeg-quality <1..95>`: downscale without upscaling and JPEG-encode pages before upload (defaults `1600` / `85`; pass `--max-edge 0` to send original PNGs). Full-resolution PNGs are kept for diagram snapping and cropping.
- `--no-cache`: disable per-page JSON caching under `<work-dir>/pages-cache/`.

Zero-API manual workflow:

```bash
# Print the system prompt, user prompt template, and JSON schema.
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/parse.py --dump-prompt

# Normalize and validate a draft JSON produced manually with any Vision chat.
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/parse.py \
  --validate-draft work/gate-ee-2020-extractor-test/raw-draft.json \
  --meta work/gate-ee-2020-extractor-test/meta.json \
  --work-dir work/gate-ee-2020-extractor-test \
  --out work/gate-ee-2020-extractor-test/draft.json
```

Guarantees:

- Always locks `answerSource` to `"derived"` (only `answer_key.py` assigns
  official provenance).
- Normalizes option IDs to lowercase (`"(A)"`, `"B."` → `"a"`, `"b"`).
- Requests plain text + Unicode math and flags LaTeX delimiters/commands with
  `contains_latex`.
- Validates strictly against Pydantic `extra="forbid"` schemas and snaps
  diagram box top/bottom edges outward onto clean white row bands.

### 2. Merge an official answer key

Only `answer_key.py` assigns `official_final` or `official_provisional`
provenance. Valid `nat` and `or` entries are promoted inside `questions`
(`questionType: "nat"` / `answerMatchMode: "any"`), while `mta`, `dropped`,
`key_mismatch`, and invalid `or`/`nat` entries move into `excludedQuestions`
so importable counts stay reconciled.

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

Run the synthetic `unittest` suite locally (including `test_parse.py`; zero
network or LLM calls):

```bash
tools/mock-test-extractor/.venv/bin/python \
  -m unittest discover -s tools/mock-test-extractor/tests -v
```

Note: `.github/workflows/ci.yml` does not run
`tools/mock-test-extractor/tests/` yet, so run this suite locally whenever you
modify the extractor.

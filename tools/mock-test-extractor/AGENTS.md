# Mock Test Extractor — AI Agent Runbook (`tools/mock-test-extractor/AGENTS.md`)

Operational guide for AI coding assistants running, troubleshooting, or reviewing
the offline mock-test PDF extraction pipeline in `tools/mock-test-extractor/`.
Read this file together with the repository root `AGENTS.md` before extracting
a paper or modifying extractor scripts.

## 1. Purpose, Pipeline Overview & Safety Rules

### Pipeline overview

```text
render.py -> parse.py (or manual Vision fallback) -> answer_key.py -> crop.py -> human review (review.html) -> upload.ts
```

- **Zero-LLM offline tools:** `render.py`, `answer_key.py`, `crop.py`, and
  `upload.ts` never call an LLM.
- **LLM tool:** Only `parse.py` calls Gemini Vision — and only when invoked
  without `--dry-run`, `--dump-prompt`, or `--validate-draft`.

### Hard safety rules

- **Never expose secrets.** Never print, log, paste, or commit
  `GEMINI_API_KEY`, `GEMINI_API_KEYS`, `GEMINI_API_KEY_*`, `INGEST_TOKEN`, R2
  credentials, or `.env` contents.
- **Never disable TLS verification** (do not set `http.sslVerify false` or pass
  insecure TLS flags).
- **No unapproved production writes.** Never upload to production R2
  (`https://files.hodivo.app`), Neon, or pass `--confirm-production` without
  explicit human approval.
- **Test locally with a scratch ID first.** Use a scratch `sourcePaperId` (such
  as `gate-ee-2020-extractor-test`) during local verification before targeting a
  live paper ID.
- **Never fabricate content.** Student accuracy comes first. Never guess
  answers, options, math expressions, or missing metadata defaults. Leave
  unknowns `null` and flag them in `needsReview` for manual review.
- **Do not `source .env` in zsh/bash.** Unquoted `&` characters in `.env`
  values break shell parsing (`parse error near '&'`). Parse `KEY=VALUE` lines
  in Python or pass required env vars explicitly on the command line.
- **Run `gh` directly** rather than inside environments with broken keychain
  TLS.

## 2. Environment & Setup

Create the Python 3.12 virtual environment with `uv` and install the pinned
dependencies (matching `README.md`):

```bash
uv venv tools/mock-test-extractor/.venv --python 3.12
uv pip install --python tools/mock-test-extractor/.venv/bin/python \
  pdfplumber==0.11.10 \
  pypdfium2==5.14.0 \
  pillow==12.3.0 \
  httpx==0.28.1 \
  pydantic==2.14.1
```

### Environment variables

- `GEMINI_VISION_MODEL`: selects the Vision model for `parse.py`. The code
  defaults to `gemini-3.8-flash` (`services/ai/providers/gemini.py`), which has
  timed out in live tests — **always recommend passing `--model gemini-2.5-flash`**.
- `GEMINI_API_KEYS`: comma-separated ordered key pool, rotated automatically on
  HTTP 429 / `RESOURCE_EXHAUSTED`.
- Fallbacks checked after `GEMINI_API_KEYS`: `GEMINI_API_KEY`, then numbered
  `GEMINI_API_KEY_1`, `GEMINI_API_KEY_2`, … in numeric order.
- `GEMINI_VISION_MODEL` **never** inherits `LLM_MODEL`.

## 3. Strict Extraction Rules (Schema `1.0`, Pydantic `extra="forbid"`)

All models in `schema.py` enforce `ConfigDict(extra="forbid")`. Do not add
undocumented keys.

- **With an official answer key (`--extract-only`):** transcribe only. Do not
  solve or write explanations. `parse.py --extract-only` normalizes every
  question to:
  - `answerSource: "derived"`
  - `correctOptionId: null`, `correctOptionIds: null`
  - `answerMatchMode: "exact"`
  - `natMin: null`, `natMax: null`
  - `explanation: ""`
  - For manual/fallback JSON, leave `topicId: null` unless an approved taxonomy
    is supplied in `meta.json` (`parse.py --extract-only` keeps `topicId` in its
    schema and flags `unknown_topic` only when `allowedTopics` is set).
- **Without an official answer key:** omit `--extract-only` so Gemini derives
  answers and explanations. `parse.py` still locks `answerSource` to `"derived"`
  for manual review. Only `answer_key.py` assigns `"official_final"` or
  `"official_provisional"`.
- **Continuous `sourceQuestionNumber` across sections.** Never restart numbering
  at `1` in a later section (for example, GATE `GA 1..10`, `EE 11..65`), or
  earlier questions get overwritten during deduplication. Double-check
  unnumbered split questions continuing across page breaks — Vision can mislabel
  them with the wrong lower number.
- **Plain Unicode math only.** Do not emit LaTeX delimiters or commands
  (`$...$`, `$$...$$`, `\(...\)`, `\frac`, `\sqrt`, `\alpha`, etc.) — `parse.py`
  flags them with `contains_latex`. Use Unicode symbols instead:
  `√`, `²`, `³`, `₁`, `₂`, `−`, `Ω`, `τ`, `α`, `∠`, `°`, `±`, `π`, `≤`, `≥`.
- **Option IDs and text-only options.** Option IDs must be lowercase (`"a"`,
  `"b"`, `"c"`, `"d"`). Text-only options must have empty `diagrams` (omitted
  by `dump_clean_draft()` when writing `cropped.json`).
- **Question types (`schema.py`):**
  - `single-choice`: standard MCQ with 2+ options.
  - `multi-select`: MSQ with 2+ options; `answerMatchMode: "exact"`,
    `correctOptionId: null`, `correctOptionIds: [...]`.
  - `nat`: Numerical Answer Type with empty `options: []`,
    `correctOptionId: null`, `correctOptionIds: null`,
    `answerMatchMode: "exact"`, and either both `natMin` and `natMax` as finite
    numbers (`natMin <= natMax`, no booleans) or both `null`.
  - **OR-MCQ:** `questionType: "single-choice"`, `answerMatchMode: "any"`,
    `correctOptionId: null`, and at least 2 unique valid `correctOptionIds`.
- **Exclusions (`excludedQuestions`).** Allowed `reason` values: `nat`, `mta`,
  `dropped`, `missing_box`, `multi_figure`, `or_key`, `key_mismatch`,
  `invalid_option`, `manual`. Never list the same `sourceQuestionNumber` in both
  `questions` and `excludedQuestions`.
- **Diagram boxes (`DiagramBox`).**
  - `box`: normalized integer tuple `[ymin, xmin, ymax, xmax]` in `0..1000`,
    satisfying `0 <= ymin < ymax <= 1000` and `0 <= xmin < xmax <= 1000` (no
    booleans).
  - `role`: `"figure"` (default) or `"table"`.
  - `alt`: concise description (`str | None`).
  - `paddingPx`: default `14` (`0..120`).
  - `autoTrim`: default `true`.
  - **Verify `page` matches the exact 1-indexed PDF page where the figure
    appears** (Vision has returned `page: 1` for a figure on page `18`).
  - Keep full-resolution PNGs in `pages/` for whitespace snapping and cropping.

## 4. End-to-End Copy-Pasteable Workflow

### Step 0: Create `meta.json`

Matches `ExamMeta` and `SourcePaperMeta` in `schema.py` (optional
`allowedSections` / `allowedTopics` may also be included):

```json
{
  "exam": {
    "groupId": "gate",
    "groupLabel": "GATE",
    "examKey": "gate-ee",
    "examName": "GATE Electrical Engineering"
  },
  "sourcePaper": {
    "sourcePaperId": "gate-ee-2020-extractor-test",
    "setSlug": "gate-ee-2020-extractor-test",
    "title": "GATE EE 2020 (Extractor Test)",
    "examCycleYear": 2020,
    "stageId": "paper",
    "stageLabel": "Single Paper",
    "paperTypeId": "official-pyq",
    "paperTypeLabel": "Official PYQ",
    "sittingDate": null,
    "shift": null,
    "verificationStatus": "pending"
  }
}
```

### Step 1: Render PDF pages

```bash
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/render.py \
  --pdf path/to/question-paper.pdf \
  --out work/gate-ee-2020-extractor-test \
  --dpi 200 \
  --answer-key-pdf path/to/official-answer-key.pdf
```

### Step 2: Run `parse.py` (preflight + live extraction)

```bash
# Preflight page count, resolved model, and request estimate (zero API calls).
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/parse.py \
  --work-dir work/gate-ee-2020-extractor-test \
  --meta work/gate-ee-2020-extractor-test/meta.json \
  --model gemini-2.5-flash \
  --pages 1-18 \
  --max-pages 20 \
  --dry-run

# Recommended live extraction (transcribe-only mode).
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/parse.py \
  --work-dir work/gate-ee-2020-extractor-test \
  --meta work/gate-ee-2020-extractor-test/meta.json \
  --out work/gate-ee-2020-extractor-test/draft.json \
  --model gemini-2.5-flash \
  --pages 1-18 \
  --max-pages 20 \
  --extract-only \
  --force-ipv4 \
  --thinking-budget 0 \
  --timeout 45 \
  --max-edge 1600 \
  --jpeg-quality 85 \
  --skip-failed-pages
```

Notes:

- Pass `--no-cache` to bypass per-page caching under `<work-dir>/pages-cache/`.
- Pass `--dump-prompt --extract-only` to inspect the exact system prompt, user
  prompt template, and response JSON schema with zero API calls.

### Step 2b: Hybrid Fallback Workflow (for `RECITATION` or skipped pages)

When pages fail with `RECITATION` or `gemini_incomplete_or_refused`, run those
**skipped pages only** through another Vision chat (ChatGPT Desktop,
Antigravity, Claude, etc.) using the prompt below:

```text
Transcribe every complete question visible on this rendered exam page image into
strict valid JSON only (no markdown fences, no commentary).

Rules:
- TRANSCRIBE ONLY: do NOT solve, infer answers, or write explanations.
- Use continuous sourceQuestionNumber across sections (never restart at 1 in a
  new section). Check the page header and surrounding question numbers.
- Plain text + Unicode math ONLY (√, ², ³, ₁, ₂, −, Ω, τ, α, ∠, °, ±, π, ≤, ≥).
  Never use LaTeX delimiters or commands ($...$, \frac, \sqrt, etc.).
- Question types: "single-choice", "multi-select", or "nat" (options: []).
- Lowercase option IDs: "a", "b", "c", "d". Leave "diagrams": [] for text-only
  options.
- For any figure, circuit, graph, waveform, or table, emit a DiagramBox with:
  {"page": <exact 1-indexed PDF page>, "box": [ymin, xmin, ymax, xmax],
   "role": "figure"|"table", "alt": "<concise description>"}
  using integer coordinates in 0..1000 with small padding around labels/ticks.
- Omit incomplete/split questions cut off by a page break and list them in
  "warnings".
- Output shape:
  {"questions": [...], "excludedQuestions": [...], "warnings": [...]}
```

Merge the partial JSON outputs into `raw-draft.json`, verify continuous
`sourceQuestionNumber` and exact 1-indexed `diagram.page` values for every
figure, then normalize and validate with zero API calls:

```bash
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/parse.py \
  --validate-draft work/gate-ee-2020-extractor-test/raw-draft.json \
  --meta work/gate-ee-2020-extractor-test/meta.json \
  --work-dir work/gate-ee-2020-extractor-test \
  --out work/gate-ee-2020-extractor-test/draft.json
```

### Step 3: Create `answer-key.json` and run `answer_key.py`

Minimal example covering `ok`, `or`, `nat`, `mta`, and `dropped` (matches
`AnswerKeyDocument` / `AnswerKeyEntry` in `schema.py`):

```json
{
  "schemaVersion": "1.0",
  "sourcePaperId": "gate-ee-2020-extractor-test",
  "answerSource": "official_final",
  "sourceUrl": "https://example.gov.in/official-answer-key.pdf",
  "entries": [
    { "sourceQuestionNumber": 1, "status": "ok", "correctOptionId": "b" },
    {
      "sourceQuestionNumber": 2,
      "status": "or",
      "correctOptionIds": ["a", "c"]
    },
    {
      "sourceQuestionNumber": 3,
      "status": "nat",
      "minValue": 4.9,
      "maxValue": 5.1
    },
    { "sourceQuestionNumber": 4, "status": "mta", "notes": "Marks to All" },
    {
      "sourceQuestionNumber": 5,
      "status": "dropped",
      "notes": "Question dropped"
    }
  ]
}
```

Merge the key:

```bash
tools/mock-test-extractor/.venv/bin/python \
  tools/mock-test-extractor/answer_key.py \
  --draft work/gate-ee-2020-extractor-test/draft.json \
  --key work/gate-ee-2020-extractor-test/answer-key.json \
  --out work/gate-ee-2020-extractor-test/merged.json
```

`answer_key.py` strips `missing_answer_key` and `unverified_derived_answer`
(`_RESOLVED_KEY_REVIEW_FLAGS`) when promoting `nat`, `or`, and `ok` entries,
while preserving all other `needsReview` flags.

### Step 4: Crop diagrams and build `review.html`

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

### Step 5: Manual review of `review.html`

Open `work/gate-ee-2020-extractor-test/review.html` and inspect every filter:
`All`, `Needs Review`, `With Diagrams`, and `Excluded`. Confirm there are no
clipped diagram labels, wrong source pages, LaTeX leaks, or unexpected review
flags.

### Step 6: Validate and upload (`upload.ts`)

**Note:** the input flag is `--input` (NOT `--draft` or `--in`). In API
responses, diagram URLs appear on the `diagramUrl` field (NOT `diagrams`).

```bash
# Dry-run validation (default when neither --upload-r2 nor --post is set).
pnpm exec tsx tools/mock-test-extractor/upload.ts \
  --input work/gate-ee-2020-extractor-test/cropped.json \
  --dry-run

# Local loopback R2 + import check (requires INGEST_TOKEN in env for --post).
pnpm exec tsx tools/mock-test-extractor/upload.ts \
  --input work/gate-ee-2020-extractor-test/cropped.json \
  --upload-r2 \
  --post \
  --import-url http://127.0.0.1:8081 \
  --public-base-url http://127.0.0.1:9000/hodivo-diagrams \
  --mode count-only
```

Optional flags on `upload.ts`:

- `--out <path>`: write the sanitized import payload JSON.
- `--mode rule-bound|count-only` (default `count-only`).
- `--rule-version-id <id>`: required when `--mode rule-bound`, forbidden with
  `--mode count-only`.
- `--force-upload`: re-upload crops even when already present in R2.
- `--allow-flagged`: override blocking `needsReview` flags
  (`diagram_crop_failed`, `blank_diagram_crop`, `missing_answer_key`) — only
  after manual verification.
- `--confirm-production`: required to `--post` to any non-loopback
  `--import-url` (explicit human approval only).

## 5. Failure Recovery & Edge-Case Playbook

Default PDF parser is `parse.py` with `--model gemini-2.5-flash` plus the hybrid
fallback below (do not switch to Document AI or ad-hoc parsers unless approved).

| Symptom / Error                                                                                                              | Root Cause                                                                                                                                                                                                              | Actionable Fix                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `gemini-3.8-flash` `ReadTimeout` / `gemini_network_failed`                                                                   | Default model times out in live runs                                                                                                                                                                                    | Pass `--model gemini-2.5-flash --force-ipv4 --timeout 45` (or higher).                                       |
| Request hangs before response                                                                                                | IPv6 route hang                                                                                                                                                                                                         | Pass `--force-ipv4` (binds client to `0.0.0.0`).                                                             |
| `finishReason=RECITATION` / `gemini_incomplete_or_refused`                                                                   | Known public PDFs (e.g. `EE2020.pdf` where 10/18 pages hit `RECITATION` even 1 page at a time)                                                                                                                          | Pass `--skip-failed-pages`, then transcribe only the skipped pages via Step 2b Hybrid Fallback.              |
| Content-safety block in one Vision chat                                                                                      | Model-specific safety refusal on specific pages                                                                                                                                                                         | Switch to another Vision chat (e.g. ChatGPT Desktop) for only those blocked pages.                           |
| `EE Q1` overwrites `GA Q1`                                                                                                   | Section-reset numbering collided during dedup                                                                                                                                                                           | Renumber `sourceQuestionNumber` continuously across all sections before running `parse.py --validate-draft`. |
| Mislabeled split question at top of page                                                                                     | Vision assigned a wrong lower number to a continuation                                                                                                                                                                  | Inspect the rendered page PNG, restore the full stem if truncated, and fix `sourceQuestionNumber`.           |
| Wrong `diagram.page` (e.g. page 1 header appears on Q42)                                                                     | Vision returned wrong page index (e.g. `page: 1` for a figure on page `18`)                                                                                                                                             | Fix `page` to the exact 1-indexed PDF page, re-run `crop.py`, and inspect the regenerated crop.              |
| Clipped diagram edges or axis labels                                                                                         | Tight bounding box or insufficient padding                                                                                                                                                                              | Expand `[ymin, xmin, ymax, xmax]` and/or raise `paddingPx` (max `120`), then re-run `crop.py`.               |
| `unverified_derived_answer` left beside `official_final`                                                                     | Older `answer_key.py` without flag cleanup                                                                                                                                                                              | Confirm `answer_key.py` defines `_RESOLVED_KEY_REVIEW_FLAGS` (commit `43bc5a6+`) and re-run merge.           |
| `source .env` fails with `parse error near '&'`                                                                              | Unquoted `&` in `.env` value                                                                                                                                                                                            | Parse `KEY=VALUE` lines in Python or pass env vars explicitly instead of `source .env`.                      |
| `upload.ts` unknown flag error                                                                                               | Used `--draft` or `--in`                                                                                                                                                                                                | Use `--input <path>`. Check `diagramUrl` (not `diagrams`) in API responses.                                  |
| Local browser shows blank diagrams for `http://localhost:...`                                                                | `resolveDiagramImageSrc()` in `src/lib/mock-test-diagrams.ts` only allows `http://localhost`/`127.0.0.1`/`[::1]` when `NODE_ENV` is `development` or `test` (returns `null` under `next start` / `NODE_ENV=production`) | Run the frontend with `next dev --webpack -p 8080` (add `WATCHPACK_POLLING=true` if hitting `EMFILE`).       |
| `EADDRINUSE` on port `8080`                                                                                                  | Existing `next` / `pnpm next:start` process still bound                                                                                                                                                                 | Stop the existing PID bound to `:8080` before restarting.                                                    |
| Stale cached page JSON                                                                                                       | Previous run cached an outdated page payload                                                                                                                                                                            | Delete the specific file in `<work-dir>/pages-cache/` or pass `--no-cache`.                                  |
| Remaining `needsReview` flags (`missing_answer_key`, `unverified_derived_answer`, `contains_latex`, `multi_figure_stitched`) | Unresolved extraction or key issues                                                                                                                                                                                     | Resolve each flag in the JSON/key and re-run `crop.py`. Never pass `--allow-flagged` blindly.                |

## 6. Definition of Done / QA Checklist

- **Reconciliation:** `len(questions) + len(excludedQuestions) == expected total`
  with zero duplicate or missing `sourceQuestionNumber` entries.
- **Provenance:** Official-keyed papers have `answerSource == "official_final"`
  (or `"official_provisional"`) and zero unexpected `needsReview` flags.
- **Diagrams:** Every diagram's `page` is verified against the source PDF, and
  cropped images in `review.html` are spot-checked for zero clipping.
- **Dry-run:** `upload.ts --input <cropped.json> --dry-run` exits `0`.
- **Local Docker QA (full stack):** primary and replica question counts match,
  Redis sync reports `pending=0, lag=0`, diagram URLs return HTTP `200`, and the
  browser renders diagrams, OR-MCQ, and NAT questions cleanly.
- **Production rollout prerequisite:** apply migrations
  `20261222120000_add_mock_question_diagrams`,
  `20261222180000_add_mock_question_answer_match_mode`, and
  `20261223000500_add_mock_question_nat` to **both** Neon (`DATABASE_URL`) and
  `hodivo-slave-db` (`SLAVE_DATABASE_URL`) before deploying or uploading.
- **Offline tests:** (Note: `.github/workflows/ci.yml` does not run these yet.)
  ```bash
  tools/mock-test-extractor/.venv/bin/python \
    -m unittest discover -s tools/mock-test-extractor/tests -v
  ```
- **Reporting:** Always report local verification separately from live or
  production checks.

### Mistakes not to repeat

- [ ] Keep the paper's own question numbers. Marks depend on them.
- [ ] Answers match the official or trusted key exactly. Never solve a question
      to override the key.
- [ ] No lost text: referenced statements, blanks, currency signs, braces and
      maths grouping are all there.
- [ ] A question with several correct answers is not single-choice.
- [ ] Every question has a section and a topic, using names that already exist.
- [ ] One clean figure each, not duplicated or repeated in the question text,
      with full alt text and no third-party marks.
- [ ] No scratch IDs or test titles at upload. Replacing a live paper needs new
      question IDs, so "retry mistakes" does not mix old and new.
- [ ] Before upload, a second model compares every question, and marks compute
      on the built paper (not `null`).

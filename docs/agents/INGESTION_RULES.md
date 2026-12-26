# Ingestion rules

Read before changing sources, extraction, ingestion, or job imports.

## Hard rules for extraction schema

- Every eligibility field that's a number (marks %, age, years) must be its
  own numeric field — never buried inside a text sentence — so matching code
  can do direct comparisons.
- Every field must allow null/not-specified. Never let the LLM guess a
  default (e.g. inferring "General" category when unstated). Null means
  "verify manually," not a hard yes/no.
- category_relaxation_applies is a boolean per notification — some job types
  (e.g. Army) give zero category relaxation. Never assume one uniform rule
  applies across all notification types.

## Scope discipline

- v1 = 1-2 real sources only. Do not scrape "all of India" — expand one
  source at a time, only after the current one works end-to-end.
- One small site-specific "fetch" script per source (HTML scrape or PDF
  download — either way, output plain text) feeding one shared LLM "extract"
  function. Adding a source later = one small fetch script, not a rebuild.

## v1 architecture (decided)

```
cron → Python source adapter → fetch raw text → hash check → changed?
                                                   no  → skip
                                                   yes → Python LLM extraction
                                                         → Python validation/dedup
                                                         → TS /api/internal/ingest
                                                         → Postgres: notifications table
Postgres: notifications → web form (edu/category/DOB) → SQL filter → matches + URLs
```

- Scraping/extraction runs on a schedule (cron), never on a user request —
  N users just read the same pre-populated Postgres table.
- Change detection: hash the raw fetched content per source and skip LLM
  extraction if the hash is unchanged. Postgres stores this hash. Redis serves
  the production sync stream and application caches.
- Before sending PDF/HTML text to the LLM: trim it. Keyword-search for
  section headers (Eligibility, Age Limit, Educational Qualification,
  Category) and slice out just that window — don't send full 100+ page
  documents. No RAG/embeddings/vector DB for this; it's one document, not
  search across many.
- `/api/internal/ingest` receives only clean structured posts after Python
  extraction. It is a persistence boundary, not an extraction step.
- This is not an "agent" product — no MCP, no LangChain/LangGraph, no
  autonomous tool loop. It's a script pipeline + a plain matching query.

## Job import & official-source lookup rule

- When preparing or importing researched jobs via `scripts/import-researched-jobs.mjs`,
  verify that every post has `officialPostedDate` (`official_posted_date`),
  `locations` (city/state or `"All India"`), `employment_type`, `pay`,
  `applicationLastDate`, and official links (never third-party aggregators).
- If any of these fields are missing or `null` in pasted user input, search the
  official recruitment notice or official board website on the internet to fill
  them accurately; if still unverified, leave `null` and never guess.
- For AI-assisted job discovery and extraction, use the compact prompt in
  [docs/RESEARCH_EXTRACTION_PROMPT.md](../RESEARCH_EXTRACTION_PROMPT.md) so
  results match Hodivo's schema, SEO title rules, HTTPS logo validation,
  deduplicated locations, and direct official `.pdf` paper links.

# Corporate job collector (first slice)

Reads recent jobs from Greenhouse, Keka and Workable feeds and company careers pages, extracts structured records with Kiro
(Codex fallback), checks them with a different model, runs deterministic code checks matching
`src/lib/corporate-jobs/parse-job.ts`, and writes a report to
`outputs/corporate/<timestamp>.json`.

The AIs run with their shell and tools off (`runners.py`), because job pages are
untrusted. Retest with a secret file after upgrading a tool or changing a flag.

Prompts are read at runtime from `docs/CORPORATE_JOBS_COLLECTION.md` — never
copied into code.

## Company feeds

In `companies.json`, use the employer's own domains and careers URL. Set
`board` to its public board name and choose the matching `source`:

- `greenhouse` (default) uses the existing Greenhouse board token.
- `keka` uses the subdomain and requires the careers widget's `embedId`.
- `workable` uses the account slug. Repeated shortcodes share one posting
  with all visible locations.
- `page` reads the careers page; use a short unique `board` slug.

Page listings use grounded dates to process newest jobs first and skip old jobs
without downloading them. Oversized pages use the matching JSON-LD job; missing
matches are skipped. Failed extractions are retried, and 404/410 links leave the
baseline queue. The checker permits at most two corrections by different tools.

Feed sources skip undated jobs. Page sources remember the first complete list in
`outputs/corporate/seen.json` and process undated jobs newly appearing afterward.
Use `--include-existing` to inspect existing undated page jobs in dry runs; it
cannot be combined with `--publish`. A failed or malformed feed skips that
company for the run. Keep shared recruiting hosts out of `domains` because
the collector checks each job link against the configured tenant.

## Run

Dry run (nothing is sent):

```sh
python3 -m services.ai.corporate.run --days 3 --per-company 3
```

One company by name or board:

```sh
python3 -m services.ai.corporate.run --company GitLab --days 3 --per-company 3
python3 -m services.ai.corporate.run --company achiralabs
python3 -m services.ai.corporate.run --company Leucine
```

Publish to the local API (only `localhost` / `127.0.0.1` is accepted in this
slice):

```sh
export INGEST_TOKEN=...
export HODIVO_API=http://127.0.0.1:8081
python3 -m services.ai.corporate.run --days 3 --per-company 3 --publish
```

AI results are cached atomically in `outputs/corporate/cache.json` keyed by
`board:employerJobId:updated_at:promptHash` so reruns skip completed AI calls.
Saved location fields are kept in `outputs/corporate/locations.json` so reruns
keep the same `countryCode`, `region` and `city`. A tool that fails twice in a row is
skipped, and the run stops when none is left.

## Preparation paths

```sh
python3 -m services.ai.corporate.paths --role "Backend Developer" --role "Accountant"
```

Saves one path per role in `outputs/corporate/paths/` for review. Nothing is sent.

## Tests

```sh
python3 -m unittest services/ai/tests/test_corporate.py
```

## Not built yet

- List-page jobs without their own link are skipped.
- Pagination is not followed.

- Finding companies
- Marking removed jobs
- Schedule
- Videos

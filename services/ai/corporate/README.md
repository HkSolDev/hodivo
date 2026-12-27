# Corporate job collector (first slice)

Reads recent jobs from Greenhouse feeds, extracts structured records with AGY
(Codex fallback), checks them with the other model (no fallback to the same
model), runs deterministic code checks matching
`src/lib/corporate-jobs/parse-job.ts`, and writes a report to
`outputs/corporate/<timestamp>.json`.

AI tools can still read local files, so this must be solved before it runs
unattended on a server.

Prompts are read at runtime from `docs/CORPORATE_JOBS_COLLECTION.md` — never
copied into code.

## Run

Dry run (nothing is sent):

```sh
python3 -m services.ai.corporate.run --days 3 --per-company 3
```

One company only:

```sh
python3 -m services.ai.corporate.run --company GitLab --days 3 --per-company 3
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
keep the same `countryCode`, `region` and `city`. The run stops when both AIs
fail twice in a row.

## Tests

```sh
python3 -m unittest services/ai/tests/test_corporate.py
```

## Not built yet

- Finding companies
- Pages without a feed
- Undated jobs
- Marking removed jobs
- Schedule
- Videos

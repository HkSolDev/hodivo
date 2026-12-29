# Corporate jobs: how the automation works now

State on 28 December 2026. Update this file in the same commit as any change in
behaviour. Why each rule exists: [CORPORATE_JOBS_DECISIONS.md](CORPORATE_JOBS_DECISIONS.md).
The earlier design draft: [CORPORATE_JOBS_COLLECTION.md](CORPORATE_JOBS_COLLECTION.md).

## Where it runs

- The old server (`ssh akash9568`), folder `~/hodivo`. It is **copied files, not
  a git checkout**, and also holds the government automation: copy corporate
  files only.
- Cron: `deployment/old-server/corporate.sh run` at 03:30, 09:30, 15:30, 21:30
  IST. `corporate.sh on|off|status` controls it.
- Logs: `~/hodivo-logs/corporate-*.log`.
- The site (TypeScript, AWS) deploys on every push to `main`. Python changes do
  **not** reach the server by merging; copy them:

```sh
rsync -aR --exclude __pycache__ services/ai/corporate deployment/old-server/corporate.sh services/ai/tests/test_corporate.py akash9568:hodivo/
```

## One run, in order

1. `dead.py`: rechecks every live job at its source. Missing twice in a row takes
   it down. No answer proves nothing; if most look gone, none is removed.
2. `run.py --days 3 --rotate 4 --per-city 3 --per-company 3 --publish`:
   - takes the next 4 cities of this time slot (`cities.json`);
   - asks the AI for employers hiring in each city, then once for each of those
     countries (`rotation.py`);
   - without AI, takes up to 3 more firms per city from Wikidata and finds the
     careers link on their own home page (`directory.py`);
   - opens each employer's own careers page; uses its Greenhouse, Workable,
     Lever, Ashby, Recruitee or Workday board only if the page links to it;
   - reads every known feed whose careers page still links to it (filtered to our places) and this run's company
     pages (`feed.py`, `pages.py`);
   - AI extracts each job, a second AI checks it (`extract.py`), code checks it
     again (`checks.py`);
   - publishes what passed (`publish.py`).
3. `paths.py --missing 2 --publish`: learning paths for up to 2 roles that have
   none. A path is sent only if the checking AI found no problems.

## Rules that block a job or path

- The site takes a new job only if posted within 3 days, and shows it for 14.
- A company's board is used only if its name matches the company's web address.
- Job sites, staffing agencies and non-public addresses are refused.
- Workday: `robots.txt` is obeyed, requests are spaced, and at most 15 recent
  jobs per employer are read each run. A job is closed when Workday answers 404
  or `S22`, applications are off, or the end date has passed. A board named by
  the employer's initials (`lbg`) counts as the employer's own.
- A learning path needs a live job with that role.
- A preview (no `--publish`) does not mark jobs handled or move the city cursor.

## AI tools

- Listing and extracting: Kiro, Codex, AGY (Helium low), Gemini. Checking: Codex,
  AGY (Helium medium), Gemini, Kiro. Searching: Codex, then Kiro. The writer never
  checks its own work; AGY and the Gemini key count as one family.
- Gemini is capped at 0.25 USD for each of the run's two AI processes.
- Page text is hostile: the tools run with commands and file access off. Retest
  with a planted secret file after upgrading a tool. AGY runs with `--sandbox`
  from an empty temporary folder; never add allow rules to its settings on the
  server or pass `--dangerously-skip-permissions`. OpenCode could not be locked
  down and is not in the pipeline.

## State files (`~/hodivo/outputs/corporate/`)

`discovered.json` employers per place, `rotation.json` city cursor, `seen.json`
handled job pages, `cache.json` AI results, `locations.json`, `dead.json` missed
checks, `empty.json` pages that listed no jobs (rested 30 days after 2 in a row;
delete an entry to retry it), `paths/` learning paths, and one dated report per
run (`ready`, `held`, `skippedCompanies`, `aiFailures`, `pagesTried`,
`noJobLinks`).

A careers page that lists no jobs has up to 3 of its "view all jobs" links tried,
then the newest 20 job pages in the site's sitemap. A sitemap page counts only if
it names the job, gives a posting date and holds a description (2,000 characters)
without closed wording. Only those newest 20 are ever offered,
from at most 6 sitemap files; a page that fails these checks is not retried.

## Looking at it

```sh
ssh akash9568 'tail -40 "$(ls -t ~/hodivo-logs/corporate-2*.log | head -1)"'
python3 -m unittest services/ai/tests/test_corporate.py
```

## Weak points and next steps

- **Few new jobs.** Many company pages give "no job links found" (they need a
  browser), and feeds often have nothing from the last 3 days.
- **Learning paths often fail** the checker and stay unpublished.
- Some real employers are refused when their name differs from their web address.
- A job a feed reader skips (unlisted or undated) counts as closed.
- A careers page is checked for the board link, not for each job title.
- No corporate job email is sent to anyone yet.
- "Remote" appears in the site's city filter as if it were a city.
- Workday refuses fast readers; the collector never poses as a browser.
- A very large Workday employer may have jobs in our cities beyond the 15 read.
- Not built: SmartRecruiters feeds, filling an empty "Similar jobs" box.

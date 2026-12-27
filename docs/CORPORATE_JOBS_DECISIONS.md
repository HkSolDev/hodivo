# Corporate jobs: decisions and history

Why the corporate jobs section is built the way it is. Add to this file in the
same commit as the change it explains.

## Goal

Help people anywhere find a fresh, real job, understand whether it fits, and
apply on the company's page. First version: two weeks from the go-ahead.

## Decisions (27 December 2026)

- Separate tables from government jobs; the eligibility fields do not fit.
- Same site, account and sign-in; own menu and home at `/corporate/jobs`.
- Jobs come from company career pages, worldwide, all fields and company sizes.
- Only jobs posted in the last 2-3 days are collected. A job shows for 14 days.
- No company date: show our publish date, labelled "Added on Hodivo".
- Our own simple summary and a link to the employer; never a copied description.
- Unstated details stay empty and show "Not stated". Nothing is guessed.
- Search pages from day one. Google job markup only with company permission.
- One AI writes, another checks, using the AGY and Codex subscriptions.
- Recruiter links only when publicly tied to the job; contacts are never sold.
- Payment is left until after launch.

## History

- Job schema drafted: company, job and job location tables.
- Employer job ID and source URL became two columns, so an ID found later does
  not look like a new job.
- `field` became a fixed list, so filters and videos do not split one kind of
  work across several spellings.
- One row per city replaced the location table, so salary, visa and dates can
  differ by city. Screens will group matching rows into one card.

- Failing tests written first for three rules: 14-day visibility, failed checks
  never removing a job, and no duplicates when an employer ID appears later.
  `src/lib/corporate-job-rules.ts` holds the empty functions.

- The three rules are written, one per file, in `src/lib/corporate-jobs/`.
  Deliberate shortcuts carry a `ponytail:` comment that says when to revisit.

- The daily check now also retires jobs: after 14 days a job is marked expired
  whatever the read finds, and never returns to live. The row is kept.

- Collection instruction for the automation drafted in
  `docs/CORPORATE_JOBS_COLLECTION.md`; still under discussion.

- AGY finds companies and career pages; job feeds are used where they exist.
- Page title and meta description: first planned to be built from job data;
  later changed to stored fields (below).

- No content hash: a job is read once, by its ID or page address. Later edits
  by the employer are missed until the job leaves after 14 days.

- The website, when built, also hides anything older than 14 days, in case the
  automation stops running.

- No approval step for companies: the AI finds and adds them, returns data in
  the schema's shape, and the backend checks it before saving.
- A job never shows before its publish time.

- No content hash. Job ID and page address match known jobs; the AI compares
  with stored jobs where those do not settle it.

- Gateway step 1: `parse-job.ts` treats everything sent as untrusted, rejects
  wrong or unknown values and builds the location key itself.

- Separate `seoTitle` and `seoDescription`, written by the AI, plus a plain
  `title` beside the company's exact `employerTitle`. Replaces the earlier idea
  of building page titles from job data.

- The automation prompt carries every length limit (seoTitle 70,
  seoDescription 170 and the rest) and the rules for spelling names, so a job is
  not refused for a limit the AI was never told.

## Still open

- Migration, saving accepted jobs, the endpoint; saved and applied jobs; preparation videos.
- Screen design, ads, EU consent, first companies.

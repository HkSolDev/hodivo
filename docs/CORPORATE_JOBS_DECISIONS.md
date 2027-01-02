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

- Gateway built: migration, saving, copy to the read database and
  `POST /api/internal/corporate-jobs`. Tested on the local Docker databases
  only; nothing applied to production.
- Page address is unique only for jobs without an employer ID, so a reused page
  can hold a new opening. The partial index is hand-written in the migration.
- The generated migration tried to drop a hand-written study resource index.
  Read every generated migration before applying it.
- A new job is refused if posted over 3 days ago, closed, or its company asked
  for removal. The careers list address needs an employer ID.
- The read copy is locked before the primary is read, and drops deleted rows.
- The first AI test run invented field names; the prompt now lists them exactly,
  and a test keeps it in step with the code.

- Checking that an apply link is genuine is the automation's job; the rules are
  in the collection doc. The backend only checks and saves.

- Undated jobs: the automation remembers each company's first list and sends
  only jobs that appear later. The backend does not check this.

- Preparation videos belong to a role, which jobs point to, grouped by stage.
  Never removed; title and thumbnail are refreshed every 30 days. An AI check
  replaces the earlier plan that the owner approves each one; a video can be
  hidden by hand.
- Every job must name a role.

- A video is hidden through an endpoint, not by editing the table, so the read
  copy follows.

- Stages differ for each role, as in the owner's reading library, instead of
  four fixed interview stages. Each has its own videos, reading links and task.
- A video is stored once and placed in stages, each place with its own reason
  and level. A path is saved whole; what is dropped is retired, not deleted.

- AI picks the videos for each stage, from community recommendations, the
  YouTube API, using both; community picks alone if the API is down. Code confirms each video with YouTube before sending.

## Still open

- Removal requests: parked while the site is small. A request stops new jobs
  but does not hide stored ones, so those would be removed by hand.
- No endpoint yet for reporting that a job has gone from the company page.
- No rate limit or server cache on the public job search. Add one before
  launch if traffic or the number of jobs makes it needed.
- Screen design, ads, EU consent, first companies.

## Read side for the website (27 December)

- Public read endpoints under `/api/corporate/`, listed in
  `CORPORATE_JOBS_API.md`. They read the read copy and cache for one minute, so
  expired jobs and hidden videos leave quickly.
- One card per company and title, with its cities, as agreed. Filters apply
  before grouping, so a card lists only the matching cities.
- A job that states no experience stays in an experience filter.
- A removed or expired job answers 410; an unknown address 404.
- Role pages are addressed as `name-id`, so no new column is needed. A stage
  with no visible video and no reading is skipped; a role with no stage is not
  listed.
- Saved and applied share one table, `CorporateJobTracking`, written and read on
  the primary so a person sees their change at once. It is not copied to the
  read copy.
- Hidden jobs are not stored on the server; the website keeps them in the
  browser. Change this if hiding should follow the account.

## Search changes for V0 (27 December)

- Work mode (remote, hybrid, on-site) replaces the remote-only filter, because
  people also search for hybrid. A role filter is added.
- Search covers job title, company, role and skill. Skill matching ignores
  capitals and needs one hand-written query, with no new column or tool.
- `experienceMaxYears` is stored so a range can be shown. The experience filter
  still uses only the minimum: someone with more years may still apply.
- A card for several cities shows pay or work mode only when all cities agree.
- Verification is the automation's job. The site checks shape only, so pages
  must not say "verified".

- Job type is one of four fixed values, decided by the automation from the post
  and left empty when unclear. Unstated jobs are hidden only when a type filter
  is chosen.
- Corporate pages carry no link to government jobs for now: government jobs are
  India only. Add it per country later.

## List and detail pages (27 December)

- Filters are a plain form, so each search has its own link and works without
  JavaScript. Filtered pages are not indexed.
- Picking a country filters at once (owner, 28 December 2026). The other filters
  still wait for "Show jobs", so a phone does not reload after each tick.
- The bottom bar has one tab, "Jobs". Saved and Prepare join when built.
- Missing facts show "Not stated", faintly. They are not hidden.
- The description is shown as points, one line each from the automation.
- A removed job answers 404, not 410, because Next pages cannot send 410.
- Government links are not shown in the corporate navigation.
- The list shows all countries until the visitor picks one (owner, 2 January
  2027). The Cloudflare country guess was removed: Google crawls mostly from the
  US, so it saw mainly US jobs. The choice lives in the address only.
- Pages have numbered links, so crawlers and people reach deep pages quickly.

- The look follows the owner's list and detail designs, with the system font
  (no web fonts) and the site's colour tokens.
- Server renders the page, filters and cards. Only Save, Hide and the Apply
  window run in the browser. The list shows a skeleton while jobs load; later
  pages and job pages are not streamed, so a missing one still answers 404.
- Hide is kept in the browser. On phones the filters sit behind one button.

- The job page follows the owner's design: one column of cards, Apply and Save
  inside the title card on all screens. A pinned phone bar was tried and
  dropped. Share sits at the bottom right. A two-column layout was
  tried and dropped. Corporate pages have their own short footer with no
  government links.

- Government or corporate interest (agreed direction, not built): read it from
  what a signed-in person saves and applies to; both sides means "both".
  Signed-out visitors are served by the page they are on.

- Filters are one "Filters" panel on every screen (a bottom sheet on phones),
  using the browser's popover, so there is no custom focus or scroll code. It
  replaces the row of drop-down pills, which wrapped badly. Browsers from before
  2023 cannot open the panel; search and country still work there.
- The city list follows the country only after a search. Kept simple for now.
- Corporate components are grouped as `list/`, `job/` and `shared/`, with a map
  in `components/corporate/README.md`.

- Desktop list is aligned rows (title, place, pay, age, actions) so jobs can be
  compared down a column. A card grid and a side preview were considered.
- Quick links "All, Remote, Hybrid, On-site" sit under the search box. The
  reviewer would have waited for more jobs; the owner wants filtering in view.
  They are submit buttons, so unsent search text and country go with them.
- No field categories or sidebar until there are many more jobs.

- Saved page: Saved and Applied tabs, built on the existing tracking list; the
  only backend change is sending the apply link (never for a removed job).

- Prepare pages (corporate only): everything shown was already stored per stage.
  One stage opens at a time using the browser's own details element. YouTube
  loads only after a click. "Mark done" is kept in this browser for now.
- Videos use YouTube's own player with its full controls. Liking, comments and
  subscribing need YouTube itself, so each card has "Watch on YouTube".

## Rate limit, sitemap and legal (27 December)

- Public corporate reads limit each `cf-connecting-ip` to 120 requests per
  minute; requests without that header (server rendering) are not limited.
- The sitemap lists `/corporate/jobs`, `/corporate/prepare` and their pages when
  non-empty. A failed jobs or roles request or an expired deadline stops generation
  so crawlers never receive a partial list. Each job location uses its own
  `publishedAt` for `lastmod` (the list API now returns it per place): the first
  save fixes the page content, and the card's date is only its newest city's.
- Privacy and terms pages cover corporate job tracking, browser-only state,
  country estimate, YouTube player/thumbnails, email updates and AI summaries.

## Interest tags for email targeting (27 December)

- `GOVERNMENT` and `CORPORATE` were added to `AccountTag` so email digests go
  to the right people. A person can carry both.
- Navigation writes a `hodivo_section` cookie (`government` or `corporate`,
  skipping `/sign-in`, `/auth` and `/profile`). Only the Google sign-in
  callback and local dummy sign-in apply it; passkey sign-in and session
  refresh do not. New accounts without the cookie receive `GOVERNMENT`.
  Tagging failures never block sign-in.
- Saving or applying to a government job adds `GOVERNMENT`, and newly marking a
  corporate job saved or applied adds `CORPORATE`. Repeat marks do not re-add
  a tag the person turned off.
- `listDigestUsers` requires `GOVERNMENT` in addition to the existing
  verification and advertiser rules.
- Profile lets signed-in users change both choices through `GET` and `PUT`
  `/api/interests`, and sign-in return paths now allow `/corporate/`.
- **Release ordering:** the old code cannot read the new tag values. So:
  apply the migrations (they only add values) to both databases; pause the
  digest; deploy the API and worker; then run
  `scripts/sql/backfill-government-tag.sql` on both databases; resume the
  digest. Rolling back after that needs the new tags removed first. Do not send
  corporate imports until the new worker is listening.

## First collector slice (27 December)

| Decision                                                                                        | Why                                                                                               |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Prompts are read at runtime from `docs/CORPORATE_JOBS_COLLECTION.md`                            | Keeps one source of truth; prompt edits never drift from the script                               |
| First slice reads Greenhouse feeds only (`companies.json`: 5 companies)                         | Validates the pipeline with structured, low-risk feeds before scraping arbitrary pages            |
| Undated jobs are skipped in this slice                                                          | First-full-read state tracking belongs in a later slice                                           |
| Partial or failed feed reads raise and skip that company                                        | Prevents incomplete reads from looking valid                                                      |
| Code overrides company, job ID, employer title, source/apply links and posted date              | Identity and source facts come from the feed, never the AI                                        |
| AGY extracts (Codex fallback); Codex checks (AGY fallback); stops after 2 double failures       | Two model families reduce blind spots; stopping avoids burning runs during usage limits           |
| AI results are cached atomically per `board:jobId:updated_at` in `outputs/corporate/cache.json` | Reruns cost no AI calls and crashes lose little work                                              |
| Publish checks refuse any API host outside `localhost`/`127.0.0.1`                              | Keeps this first slice isolated to local testing                                                  |
| Apply links are checked via HEAD/GET with redirect host checks against company/`greenhouse.io`  | Ensures links open and stay on trusted domains before marking jobs ready                          |
| Up to two correction rounds use different writers; cache key hashes prompts                     | Allows a second independent fix; holds if issues remain; refreshes on edits                       |
| No-search Codex, token env cleared, no publish redirects, apply id/board check, saved places    | AI tools can still read local files, so this must be solved before it runs unattended on a server |

## Left for V1

- "Report a problem" on the job page.
- "Mark done" progress on the account. In V0 the browser keeps it.

- Changed after review: once someone sets the email boxes (EMAIL_CHOSEN),
  sign-in and saving never change them. An account with no section tag still
  gets government email. Only job pages set the section cookie.

## Search discovery (27 December)

- Corporate pages are listed in `llms.txt` and allowed in robots rules.
- The sync worker sends IndexNow only pages whose content changed. A job kept
  out of search, or a role with nothing to show, is not sent.
- A failed send never fails a sync, and is not retried yet.
- Known gap: a shared video or a changed job can also change other role and job
  pages, and those are not sent. The sitemap still lists them.

## Automation plan (27 December)

- AI reads career pages; no scraper per site. Code reads a job feed where one
  exists. The owner thinks AI reads varied pages better.
- The owner's city list is in `services/ai/corporate/cities.json`, in four daily
  runs. Testing starts with Bengaluru.
- The server team is Codex, Kiro, AGY and OpenCode, not Claude, each task with
  fallbacks on other tools.
- One learning path per role, improved over time. About 3 videos a stage is a
  guide, not a limit.
- A failure never stops a run. SQLite holds the retry list: it ships with
  Python, so nothing new is installed.
- The collection doc now lists what went wrong in the government automation, so
  the corporate one is built against it, and how roles are named, so one kind of
  work has one learning path.
- `GET /api/internal/corporate-roles` now returns the whole learning path.
  Saving retires what is left out, so adding one video could have wiped the rest.
- Extract with Kiro then Codex, check with Codex then Kiro. In a test with a
  secret file, Codex and AGY read it by default and OpenCode's service ignored
  its deny rules. Codex with its shell off and Kiro with no tools did not.
  OpenCode's stricter mode could not be tested at its free limit.

## Keka and Workable feeds (27 December)

- Achira Labs and Leucine use their public Keka and Workable feeds. Both
  supply the same posting fields as Greenhouse so extraction and quote checks
  can reuse the existing pipeline. Keep numeric codes uninterpreted.
- Merge visible Workable locations by shortcode before applying the job limit.
  Check each link and redirect against the company's tenant and job ID because
  unrelated employers share these recruiting services.
- A test on Leucine held a five-city job: the checker reported the other cities
  as missing, and hybrid was written as on-site. The checker is now told that
  each city is its own record, and hybrid/remote and pay are read from
  Workable's `jobs.md`. Keka's numeric job type is no longer shown to the AI.

## Page sources

Career pages without feeds use numbered employer-domain links selected by AI. The first complete read establishes a persisted baseline across capped runs; later undated jobs are remembered only after a terminal backend result or a dry-run decision.

- The checker holds a job only for a wrong value, or a missed limit on who can
  apply or missed pay. A correct record with a small detail missing is published;
  holding it cost good jobs.

- Page listing dates must be grounded in visible text; old listings are remembered
  without downloads and newest dated jobs are read first. Oversized job pages
  use matching JSON-LD; unmatched pages are skipped. Failed extractions retry,
  while 404/410 links leave the baseline. A second correction uses a different
  writer and another independent check.
- Kiro lists a page's jobs first. Codex at low effort returned none from a page
  with 13. An empty list is checked by the other tool and is never remembered
  as a company's first read.

## Review of the first real jobs (28 December 2026)

Checking each job against the employer's page found errors the AI checker passed.

- Code removes work mode and office days that the page never states.
- Code reads "Posted" or "Updated" on the job page. An unclear date such as
  04/05/2026 is ignored; a bare month counts as its last day.
- A very large page whose job data has under 1000 characters of description is
  held: it was only a legal notice.
- The extraction instruction keeps "or" skill lists as choices, keeps required
  experience, never treats on-target earnings as salary, and keeps level codes.

Lessons taken from government automation PRs 177 to 182 (a silent empty
answer looked like success; checked records lost fields):

- A correction is laid over the earlier record, so fields it leaves out stay. It
  removes a value by sending null, and the checker reads the result again.
- A job board that returns no jobs is written in the run report.

## Building preparation paths (28 December 2026)

- `paths.py` builds paths for named roles, three at a time, and saves them in
  `outputs/corporate/paths/`. It sends nothing to the site.
- The AI gets web search and page reading only. With those switches, neither
  Codex nor Kiro could read a planted secret file. Retest after changing them.
- Code takes each video's title and channel from YouTube and opens each link.
  What cannot be confirmed is dropped. A different tool checks the whole path.
- No browser is installed: the AI's own search is enough until a page we need
  cannot be read without one.

## Running on the server (28 December 2026)

The owner asked for it to run on its own and publish.

- `deployment/old-server/corporate.sh` runs 4 times a day, one run at a time,
  on its own schedule, so government collection and email are not switched on.
- Publishing is allowed to this machine or `https://api.hodivo.app` only.
- Kiro reached its monthly limit, leaving one tool, and a writer never checks
  itself. Gemini (already paid for by the government automation) is the second.
  It is an API call, so it can read no file. Spend is capped per run.
- A learning path is sent only if the checker passes it after at most one
  correction, and only for a role with no path, so stored stages are not retired.
- Code also drops experience years not written beside "years", and skips a job
  page that never names the job. A contact form had passed as a job.
- First live publish (28 December 2026): Cloudflare refused Python's default
  User-Agent (error 1010), so the collector names itself. The site accepts a new
  job only if posted within 3 days, so the scheduled run now asks for 3, not 30.
- City rotation (28 December 2026): each of the four daily runs takes the next 4
  cities of its slot in `cities.json`, and the AI searches for employers hiring
  there. The hand-picked `companies.json` is no longer used by the schedule; the
  owner wants the AI to find employers. Job sites and agencies are refused, and
  an address that is not public is never opened.
- Lever, Ashby and Recruitee feeds are read (28 December 2026). A hiring board
  is used only when the employer's own careers page points to it, so a fake or
  borrowed board is never listed. Every known feed is read each run and filtered
  to the owner's cities in code; only AI-read pages rotate by city. A "too many
  requests" answer is retried once.
- The header logo on corporate pages goes to `/corporate/jobs`, not the
  government home page (owner, 28 December 2026).
- Dead listings (28 December 2026, owner): every run rechecks each live job at
  its source. A feed that no longer lists it, a 404, a redirect back to the list
  or a "position filled" note counts as missing; two checks in a row take the job
  down through `/api/internal/corporate-jobs/gone`. No answer proves nothing, and
  if most jobs look gone at once, none is removed.
- A board is used only if its name is the employer's website name, and the AI's
  company name matches it too (endings like "careers" or "group" aside). This
  refuses some real employers; that is better than listing another firm's jobs.
- Country search (28 December 2026, owner): besides its cities, each run asks
  once per country for employers anywhere in it, to reach startups and smaller
  towns. Board feeds also keep jobs that name the country.

## 28 December 2026: Workday and European Greenhouse

- **Why:** Autotrader uses `job-boards.eu.greenhouse.io`, which we did not
  recognise. Lloyds, Genesys, Kering and Hitachi Energy link to Workday.
- **Proof a job is real:** the employer's own page links to the board, and the
  board's record for the job says it is open. Never a job site or news site.
- **Refused means skipped.** Other open-source readers pose as a browser to pass
  Workday's blocks. We do not; we obey `robots.txt` and slow down.
- **Initials, Workday only:** `lbg` is Lloyds Banking Group. Three letters or
  more. `hitachi` for Hitachi Energy is still refused.
- **Not done:** reading a board the employer's page does not link to.

## 28 December 2026: a second way to find employers

- **Why:** finding new employers depended on two AI search tools.
- **Added:** Wikidata names firms headquartered in each city; code follows the
  careers link on the firm's own home page. It only finds employers: jobs still
  come from that page or its board, with the same checks.
- **Left out:** eu-startups.com answers "forbidden", and we do not get past
  blocks. Public board lists name no website, so no careers page can confirm them.

## 28 December 2026: the Netherlands in Wikidata

The Netherlands found no firms: Wikidata marks "NL" as outdated on the country
that Dutch cities point to, so that country item (Q55) is named outright. Outdated
codes are not accepted in general: they could match former or wrong countries.

## 28 December 2026: AGY as a backup

AGY backs up reading and checking, after Codex and Kiro and before the paid
Gemini key. Tested on the server with `--sandbox` and fake data: reads outside its
folder, shell commands, file writes and a page fetch were refused; a file inside
its folder was readable and web search worked. So it only runs from an empty
folder. Its models and the Gemini key count as one family for checking.

## Preparation progress (28 December 2026, owner)

- Corporate stage ticks use the same store as government topics: the browser when
  signed out, the account when signed in (`PrepProgress`). This replaces
  browser-only progress. Ticks made signed out join an account only after a yes.

## 28 December 2026: careers pages with no job links

Four of nine such pages were only menus, with the jobs one click further. A page
that lists nothing now has up to 3 "view all jobs" style links tried (English
only, one level). A page empty on 2 publishing runs in a row is rested for 30
days, not deleted, in case the company only had no openings. Each report counts
them (`pagesTried`, `noJobLinks`). Pages that load jobs in the browser are still
not read.

## 29 December 2026: job pages from sitemaps

Capgemini and Cisco draw their job list in the browser but publish every job page
in a sitemap, so no browser is needed. Capgemini stamps every entry with the same
date, so the newest are picked by date then job number. A sitemap page has no
listed title: it must give a title and a posting date itself, which also keeps
non-job pages out. It also needs 2,000 characters of text: Cisco's pages are
shells with no description and a "position filled" notice. Robots rules and the company's own domains still apply.

## 29 December 2026: the AI search picks the employers

The owner asked for AI-led collection with no saved employer list. Each run asks
the AI (AGY Helium first) who is hiring in the run's cities; code is its tool: it
confirms each employer on its own website, tells the AI what failed, and asks once
more. A visited employer is skipped for 3 days, then forgotten. Wikidata and the
saved list are gone. The AI gets no database or server access, because it reads
hostile web pages.

A trial that day asked the AI for job links directly: none of 19 checked were
open. Reading the named employers' job feeds in code gave 9 new jobs, so the AI
names employers and code reads the jobs. Three days, not
four, matches the 3-day age limit, so no job ages out between visits.

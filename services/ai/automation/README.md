# Job automation: what it does and why

Finds Indian government jobs and everything a candidate needs for them, checks it, and publishes it to
hodivo.app without anyone present. Full guide: `docs/AUTOMATION_GUIDE.md`. Decision table:
`docs/AUTOMATION_DECISIONS.md`.

## The idea

- **AI reads, code decides.** Models find and extract; plain code holds, matches and publishes. A model
  saying it is sure is not proof.
- **A second model checks the first.** One searches, a different one confirms. Different families make
  different mistakes.
- **Unknown stays empty.** A guessed age or qualification can wrongly turn a candidate away.
- **The job comes first.** Videos, papers and products are extras; their failure never blocks a job.
- **Safe to run again.** A retry must not create a duplicate job or lose a prepared one.
- **A script, not an agent.** Fixed steps can be tested and predicted. No autonomous tool loop.
- **The owner's subscriptions.** Most model work has no per-call bill (the two notice readers in collection
  are paid APIs), and usage limits shape every design choice.

## Where it runs

The old server, by cron: a cycle at 00:30, 06:30, 12:30 and 18:30 IST, and an email digest at 08:00 and
19:00. A cycle has taken over 4 hours, and a new one cannot start while one runs.

## One cycle

```sh
python3 services/ai/automation/rotate.py --prompts <Prompts.md> [--publish]
```

1. Retry job files that an earlier cycle could not publish.
2. Start exam updates (results, admit cards, city slips) beside the jobs.
3. For India, then 5 states (`outputs/rotation.json` remembers the next): collect, fill, check, hold
   rules, extras, publish jobs and papers, then products.
4. Add videos to jobs that went out without them, up to 2 files per cycle.

One area only:

```sh
python3 services/ai/automation/run.py --state Rajasthan --prompts <Prompts.md> [--publish]
```

Without `--publish` nothing is written to the site.

## Why some choices look odd

| Choice                                                              | Because                                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Third-party paper links are shown as previews, never as official    | Official archives are thin; users must not be misled                |
| Papers are searched once per exam, not once per notice              | One notice can hold many exams, and they shared each other's papers |
| Products link to an Amazon search when no product page is confirmed | Demanding the page returned nothing at all                          |
| A live job's recruiter name is reused for the same notice           | The importer refuses one PDF under two spellings                    |
| Same-named posts get the project added to the name                  | Ten ICMR posts were refused as the same post                        |
| Video searches are cached                                           | The daily YouTube search limit is the scarcest resource             |
| Updates are matched on recruitment, kind and day                    | A new slug alone made old news look new                             |

## History of the work

| Date       | What happened                                                                  | What it taught                                                        |
| ---------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| 2026-12-26 | Split one worker into a file per job                                           |                                                                       |
| 2026-12-26 | Videos from the YouTube API, books, exam updates, logos, rotation across India | Models recall links that do not exist, so they pick from real results |
| 2026-12-26 | Publish queue, retries, employer site check                                    | A logo or job-list timeout must not stop publishing                   |
| 2026-12-27 | Third-party papers as previews; a second model confirms                        | A model must not confirm its own result                               |
| 2026-12-27 | Publish jobs before extras, time limit per job                                 | Slow extras delayed jobs that were closing                            |
| 2026-12-27 | Distinct search titles, update de-duplication, same-name posts, video backfill | Importer rules must be mirrored before sending                        |
| 2026-12-27 | Moved 47 wrongly attached papers on the site                                   | Check what a result is attached to, not only that it is real          |

## Known gaps

- Nobody is told when a run fails or the server is off.
- A "confirmed" result is still another model's word; only links and a few dates are checked by code.
- Model tools can read local files, and pages they open are untrusted.

## Files

| File                                                              | Job                                                                                               |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `run.py`                                                          | Coordinates each stage and gates imports on `--publish`.                                          |
| `ai_runners.py`                                                   | Runs the configured model command and API clients and parses their responses.                     |
| `opencode_box.py`                                                 | Runs the OpenCode backup inside a sandbox that hides the home folders.                            |
| `prompts/job_checks.md`                                           | Holds collection, independent check and settlement prompts.                                       |
| `prompts/resources.md`                                            | Holds syllabus, paper, video and study prompts.                                                   |
| `collect/run.py`                                                  | Coordinates lead collection, source checks and report output.                                     |
| `collect/trends.py`                                               | Fetches and filters recruitment related trends.                                                   |
| `collect/site_catalogue.py`                                       | Loads local environment settings and reads Hodivo's job catalogue; provides URL and text helpers. |
| `collect/facts.py`                                                | Normalizes dates and numeric facts and checks quotes.                                             |
| `collect/duplicates.py`                                           | Matches existing jobs, confirms dates and votes on extracted facts.                               |
| `fill/run.py`                                                     | Fills each collected job, runs the independent check and records settlement evidence.             |
| `fill/settle.py`                                                  | Applies reviewer changes while retaining the bundle's existing shape.                             |
| `fill/clean.py`                                                   | Normalizes fields to the importer's supported shapes.                                             |
| `extras/run.py`                                                   | Runs the optional syllabus, papers, videos and study stages and writes their output files.        |
| `extras/syllabus.py`                                              | Validates syllabus and cutoffs; drops a cutoff with no source.                                    |
| `extras/link_checks.py`                                           | Checks that a link is HTTPS, not a search page, and a PDF where needed.                           |
| `extras/papers.py`                                                | Validates question papers and creates their import records and slugs.                             |
| `publish/find_logo.py`                                            | Asks the AI for a logo when no job of that recruiter has one.                                     |
| `publish/updates_import.mjs`                                      | Uploads updates and links them to their jobs.                                                     |
| `publish/books_import.mjs`                                        | Sends the checked products to their jobs on the site.                                             |
| `updates/run.py`                                                  | Finds, checks and relates results, admit cards and city slips; never imports.                     |
| `updates/find.py`                                                 | Uses the owner's section 02 prompt with trends and known jobs.                                    |
| `updates/check.py`                                                | A second model confirms each official notice; code checks date and link.                          |
| `updates/relate.py`                                               | Records which known job each update belongs to.                                                   |
| `updates/validate.mjs`                                            | Runs the site's update validation on the result.                                                  |
| `prompts/updates.md`                                              | Holds the find, check and relate instructions.                                                    |
| `extras/videos.py`                                                | Searches the YouTube API and keeps only videos picked from the results.                           |
| `extras/study.py`                                                 | Turns recommended products into Amazon India links with our affiliate tag.                        |
| `publish/hold_rules.py`                                           | Holds duplicate advertisements and posts restricted to serving staff.                             |
| `publish/logos.py`                                                | Applies final date checks and validates department logos.                                         |
| `__init__.py` and package `__init__.py` files                     | Mark the automation folders as normal Python packages.                                            |
| `rotate.py`                                                       | One cycle: India, then the next 5 states.                                                         |
| `publish/pending.py`                                              | Queue of job files still to publish; retried three times.                                         |
| `publish/video_backfill.py`                                       | Adds videos later to jobs published without them.                                                 |
| `health.py`                                                       | Sums up a run from its log and warns about problems.                                              |
| `site_api.py`                                                     | Reads our own site's API, retrying a stalled download.                                            |
| `publish/live_jobs.py`, `publish/same_notice.py`                  | Match the importer's idea of the same notice and post.                                            |
| `publish/titles.py`                                               | Keeps search titles filled and different from each other.                                         |
| `updates/publish.py`, `updates/dedupe.py`, `updates/published.py` | Run exam updates on their own and skip ones already on the site.                                  |
| `extras/search.py`                                                | Two tries, then a second model confirms, for papers and products.                                 |
| `extras/video_cache.py`, `extras/web_videos.py`                   | Reuse video searches; find videos on the web when the daily limit is used up.                     |
| `collect/public_fetch.py`, `collect/verify_site.py`               | Open untrusted links safely and confirm an employer's own site.                                   |

All job and resource prompts are plain files, loaded only by their own stage.

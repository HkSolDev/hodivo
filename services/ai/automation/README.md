# Job automation

## Whole India

```sh
python3 services/ai/automation/rotate.py --prompts <Prompts.md> [--publish]
```

Each cycle runs national (central government) jobs, then the next 5 of 36 states and UTs, so every one is
reached in 8 cycles (2 days at one cycle every 6 hours). `outputs/rotation.json` remembers the next state.
Exam updates are searched once per cycle and trends are reused for 5 hours. A cycle takes about 3 hours;
a second one cannot start while it runs. Nothing schedules it yet.

Run the same orchestration CLI from the repository root:

```sh
python3 services/ai/automation/run.py --state Rajasthan --prompts <Prompts.md> [--publish]
```

Omit `--publish` to collect, check and prepare files without importing jobs. `--publish` runs the existing job import and then imports validated papers. The CLI options are unchanged from `run_jobs.py`.

| File                                          | Job                                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `run.py`                                      | Coordinates each stage and gates imports on `--publish`.                                          |
| `ai_runners.py`                               | Runs the configured model command and API clients and parses their responses.                     |
| `prompts/job_checks.md`                       | Holds collection, independent check and settlement prompts.                                       |
| `prompts/resources.md`                        | Holds syllabus, paper, video and study prompts.                                                   |
| `collect/run.py`                              | Coordinates lead collection, source checks and report output.                                     |
| `collect/trends.py`                           | Fetches and filters recruitment related trends.                                                   |
| `collect/site_catalogue.py`                   | Loads local environment settings and reads Hodivo's job catalogue; provides URL and text helpers. |
| `collect/facts.py`                            | Normalizes dates and numeric facts and checks quotes.                                             |
| `collect/duplicates.py`                       | Matches existing jobs, confirms dates and votes on extracted facts.                               |
| `fill/run.py`                                 | Fills each collected job, runs the independent check and records settlement evidence.             |
| `fill/settle.py`                              | Applies reviewer changes while retaining the bundle's existing shape.                             |
| `fill/clean.py`                               | Normalizes fields to the importer's supported shapes.                                             |
| `extras/run.py`                               | Runs the optional syllabus, papers, videos and study stages and writes their output files.        |
| `extras/syllabus.py`                          | Validates syllabus and cutoffs; drops a cutoff with no source.                                    |
| `extras/link_checks.py`                       | Checks that a link is HTTPS, not a search page, and a PDF where needed.                           |
| `extras/papers.py`                            | Validates question papers and creates their import records and slugs.                             |
| `publish/find_logo.py`                        | Asks the AI for a logo when no job of that recruiter has one.                                     |
| `publish/updates_import.mjs`                  | Uploads updates and links them to their jobs.                                                     |
| `publish/books_import.mjs`                    | Sends the checked books to their jobs on the site.                                                |
| `updates/run.py`                              | Finds, checks and relates results, admit cards and city slips; never imports.                     |
| `updates/find.py`                             | Uses the owner's section 02 prompt with trends and known jobs.                                    |
| `updates/check.py`                            | A second model confirms each official notice; code checks date and link.                          |
| `updates/relate.py`                           | Records which known job each update belongs to.                                                   |
| `updates/validate.mjs`                        | Runs the site's update validation on the result.                                                  |
| `prompts/updates.md`                          | Holds the find, check and relate instructions.                                                    |
| `extras/videos.py`                            | Searches the YouTube API and keeps only videos picked from the results.                           |
| `extras/study.py`                             | Keeps only Amazon India product pages and adds the affiliate tag.                                 |
| `publish/hold_rules.py`                       | Holds duplicate advertisements and posts restricted to serving staff.                             |
| `publish/logos.py`                            | Applies final date checks and validates department logos.                                         |
| `__init__.py` and package `__init__.py` files | Mark the automation folders as normal Python packages.                                            |

All job and resource prompts remain plain files and are loaded only by their corresponding stage.

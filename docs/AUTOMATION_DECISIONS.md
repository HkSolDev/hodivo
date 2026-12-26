# Job automation: how it works and why

Last updated: 2026-12-26. Add a row when a decision changes; do not delete the old reason.

## One run

`python3 services/ai/automation/run.py --state Rajasthan --prompts <Prompts.md> [--publish]`

1. `services/ai/automation/collect/run.py` finds openings through `collect/trends.py` (trends first, then a separate hidden-jobs search) and drops what is already on the site.
2. `services/ai/automation/fill/run.py` fills each job with the owner's prompt, has a second model check it, settles differences.
3. `services/ai/automation/run.py` applies code checks and hold rules from `publish/hold_rules.py` and `publish/logos.py`.
4. `services/ai/automation/extras/run.py` adds syllabus, cutoffs, papers, videos and a study list.
5. With `--publish`, jobs are imported once, then papers. The full module map is in `services/ai/automation/README.md`.

Without `--publish` nothing is written to the site.

## Decisions

| Decision                                                                               | Why                                                                                          | Given up                                                      |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| A script runs the steps, not an autonomous agent                                       | Order, retries and publish rules must be predictable and testable                            | Less flexibility                                              |
| AGY collects, Codex checks (each is the other's fallback)                              | Owner's subscriptions, no per-call cost; a different model family catches different mistakes | Slow (minutes per job); both need login on a server           |
| Models extract, code decides what is published                                         | A model's confidence is not proof                                                            | Some good jobs are held                                       |
| Popular job sites are accepted sources, official preferred                             | Notices often lack details; candidates cross-check the same sites                            | Third-party errors can get through                            |
| Third-party data is never labelled official                                            | Owner: that would betray users' trust                                                        | -                                                             |
| Publish needs name, official link, and one of vacancies, last date, qualification, age | Owner: missing facts must not hold a job                                                     | Pages with gaps                                               |
| Unknown stays null                                                                     | A guess can wrongly reject a candidate                                                       | "See notice" on pages                                         |
| Only minimum and maximum age; no category relaxation                                   | Candidates know their relaxation; copied defaults were wrong                                 | Matching says "verify manually" near the limit                |
| Different limits for men and women: maxAge is the higher, both kept in age_rules       | Nobody is wrongly rejected                                                                   | Main tile shows the higher limit                              |
| Deputation or absorption posts are held                                                | Only serving government staff can apply                                                      | Owner may later want them labelled                            |
| Same advertisement number twice in a run: keep the first                               | Two search leads found one recruitment (AIIMS Jodhpur)                                       | -                                                             |
| Postponed or cancelled posts are held                                                  | A second run once let a postponed post through                                               | No "postponed" notice on the site yet                         |
| All data is gathered before one publish                                                | Owner: one complete job, no second update round                                              | Videos add minutes to a closing job                           |
| A failed extra step never blocks the job                                               | A missing video is better than a missed deadline                                             | Some jobs lack extras                                         |
| postName keeps the notice's wording; display_title is the readable name                | postName identifies the post on re-import                                                    | The live page needs the frontend change to show display_title |
| Study resources are written to a file only                                             | The site has no import for them                                                              | Manual step                                                   |

## Not built yet

- Exam updates (result, admit card, city slip): look from trends and from jobs already on the site, link only on same recruiter, advertisement or post, and year. Parked until job data is complete.
- Schedule on the server, daily report, date-change and correction update types.

## Known weak points

- "Confirmed" by the checker is its own word; only links and a few dates are verified by code.
- Codex and AGY can read local files; a hostile web page could try to misuse that. Settle this before running on a server.

## To look at later (parked on 2026-12-26)

- **Book recommendations on job pages.** The worker saves books to `*.study.json`; the site does not show them.
  - Tables exist: `StudyResource`, `StudyResourceMatch`, `StudyResourceProvider`, `StudyResourceOffer`,
    `PostStudyRecommendation`. No upload API was found, and no site code was found that reads them.
  - The job page takes recommendations from `content/affiliates/providers/amazon.json`, or builds a general
    Amazon search card.
  - `scripts/sync-amazon-study-resources.mjs` (branch `backup/uncommitted-dec26`) copies 13 listed books into the tables.
  - Choose: use the tables (upload API and page change), or send books inside the job data (page change only).
- **Email and Telegram alerts.** Publishing already queues an alert; decide on a daily summary before unattended runs.
- **Linking a result or admit card when its job appears later.**
- **Running on a schedule, with a daily report.**

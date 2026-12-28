# Job automation: how it works and why

Last updated: 2026-12-27. The current overview and work history are in `services/ai/automation/README.md`. Add a row when a decision changes; do not delete the old reason.

## One run

`python3 services/ai/automation/run.py --state Rajasthan --prompts <Prompts.md> [--publish]`

1. `services/ai/automation/collect/run.py` finds openings through `collect/trends.py` (trends first, then a separate hidden-jobs search) and drops what is already on the site.
2. `services/ai/automation/fill/run.py` fills each job with the owner's prompt, has a second model check it, settles differences.
3. `services/ai/automation/run.py` applies code checks and hold rules from `publish/hold_rules.py` and `publish/logos.py`.
4. `services/ai/automation/extras/run.py` adds syllabus, cutoffs, papers and a study list.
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
| All data is gathered before one publish                                                | Owner: one complete job, no second update round                                              | Extras add minutes to a closing job                           |
| A failed extra step never blocks the job                                               | A missing extra is better than a missed deadline                                             | Some jobs lack extras                                         |
| postName keeps the notice's wording; display_title is the readable name                | postName identifies the post on re-import                                                    | The live page needs the frontend change to show display_title |
| Study resources are written to a file only                                             | The site has no import for them                                                              | Manual step                                                   |

## Built since this table (2026-12-27)

Exam updates, the 6-hourly schedule and the product import are running. The daily failure report is still missing.

## Known weak points

- "Confirmed" by the checker is its own word; only links and a few dates are verified by code.
- Codex and AGY can read local files; a hostile web page could try to misuse that. Settle this before running on a server.

## Book recommendations

The worker sends checked Amazon products to `POST /api/admin/import-study-resources`, which fills the
study resource tables. The sync worker copies them to the read replica and the job page lists them.
A job with none keeps the general Amazon card. Nothing removes an old product yet.

## Unattended search and apply links (2026-12-27)

- AGY on the old server was denied a command it wanted and printed nothing with exit 0, so exam updates stayed at zero. Every AGY prompt now forbids commands.
- An empty exam update list after a failed runner is now a failed search, so the run says so.
- Job sites are searched for every job, mainly to find the exact application page. The button never points at a job site.

- Each of the top ten trends also gets its own update search, because one long prompt skipped most of them. A home page is refused as a notice link, even if that loses a real update.

- Logos may come from the recruiter's own site or a web search, not only Wikimedia, because most jobs had none. The owner chose to include Pinterest; code checks the file is a picture, not whose it is.

- A job search that neither AI answered fails the state, and the next cycle runs that state once more. Before, it looked like a state with no jobs.

- Paper search uses AGY first, Codex as backup. It was Codex only, and on a test exam that publishes its papers Codex found none while AGY found twenty. Papers run last, and a job's time limit is 15 minutes, because AGY is slower.

- Kiro is the third backup, after AGY and Codex, and spends its own credits. It may only search and read web pages; it cannot read PDFs. OpenCode is not used by the worker: unattended it ran commands on the server without asking.

- For papers the code opens the listing pages and reads the PDF links, because AGY on the old server cannot open pages. A model only chooses from those links, and the code checks each file is a PDF.

- A model that reports its usage limit is skipped until the reset time it gives, or for 30 minutes. AGY's Gemini models share one limit and its Claude models do not, so AGY Claude Sonnet is a fallback before Kiro. The memory lasts one process; a new process finds the limit again on its first call.

- Before a paper is kept, code opens the PDF and gives a model its text, or a picture of page 1 if it is a scan. Code drops it only when those pages show another exam or year. A paper nobody could check is kept, as before, and counted as unchecked.

- `rotate.py --parallel 2` runs two states side by side, after India has run alone. It is off by default: it spends the AI limits faster, and one full run has to show the jobs are no worse first.

- A confirmed exam update is held back when its notice link is dead: not found, or a refused folder. Other refusals and timeouts pass, because some government sites refuse bots; the worker does not pose as a browser.

- A vacancy category list the site cannot read is dropped at upload and the job still publishes (`--drop-bad-categories`, worker only).

- OpenCode's free DeepSeek model is a backup after AGY and Codex, and only inside [sandbox-runtime](https://github.com/anthropics/sandbox-runtime) (`opencode_box.py`). OpenCode says its permissions are not a sandbox, and on this server its deny rules were ignored. The box hides the home, temp, data and runtime folders (system folders such as `/etc` stay readable) and allows only the search service and Indian official domains, so a notice on another domain (some banks and PSUs) cannot be opened by this backup. The box has no keys. If srt is not installed, OpenCode is skipped. Install on the server, pinned because srt is a beta: `npm install --prefix ~/.local/opencode-box @anthropic-ai/sandbox-runtime@0.0.84 @vscode/ripgrep`, then link the `rg` file it brings into `~/.local/opencode-box/bin/`.

## Ideas from similar projects (read on 2026-12-28, not tested here)

- Watch official result and notice pages with code, store the links seen, and use AI only for new ones ([git scraping](https://simonwillison.net/2020/Oct/9/git-scraping/), [changedetection.io](https://github.com/dgtlmoon/changedetection.io)). Would find updates the trend search misses and spend no model quota on unchanged pages.
- Record counts, timing, rejections and failures per run, and alert on zero results or a sharp drop ([ts-jobspy](https://github.com/alpharomercoma/ts-jobspy)). Today a run that quietly got worse is found only by reading logs.
- Keep the exact source passage for each fact and check it is there ([LangExtract](https://github.com/google/langextract)). Partly done by the fill check.
- Bounded retries with backup models ([LiteLLM routing](https://docs.litellm.ai/docs/router/learn/reliability)). Already done.

## To look at later (parked on 2026-12-26)

- **Email and Telegram alerts.** Publishing already queues an alert; decide on a daily summary before unattended runs.
- **Linking a result or admit card when its job appears later.**
- **A daily report of the scheduled runs.**

## Listing pages and refused records (2026-12-28)

- An `/apprenticeships` page lists one recruitment after another. A saved record there under another name or number is not the same notice. A closed Indian Oil job saved this way made the site refuse 11 newer posts twice.
- A guard that skipped saved notices whose jobs had closed was tried and removed: re-sending a closed or undated notice duplicated its jobs.
- A refused record is listed in `outputs/refused-publish.json`. It is not retried, because the same records get the same answer. The reasons are in the run log, and a later retry of the same file may rewrite it.

# Government job automation: the full guide

State on 2026-12-28. Read this first. It says what runs, in what order, why it was built that way, what
is proven and what is not. Shorter overview: `services/ai/automation/README.md`. One row per decision:
`docs/AUTOMATION_DECISIONS.md`. **If this guide and the code disagree, the code is right: fix the guide.**

## 1. What it is, in one paragraph

A script on the owner's old home server finds Indian government jobs, exam updates and study material
with AI models, checks them with code and a second model, and publishes them to hodivo.app with nobody
present. It is a fixed pipeline, not an autonomous agent: the models answer questions, and the code
decides the order, the retries and what goes on the site.

## 2. The three rules behind everything

1. **AI reads, code decides.** A model saying it is sure is not proof. Code checks dates, links and files.
2. **A second model checks the first.** Different model families make different mistakes.
3. **Unknown stays empty.** A guessed age or qualification can wrongly turn a candidate away.

## 3. Where it runs

| Machine                                              | Does                                                              |
| ---------------------------------------------------- | ----------------------------------------------------------------- |
| Old server (`akash9568`, Ubuntu, no sudo, no Docker) | Collects, checks, publishes over the site's API, sends the digest |
| AWS                                                  | Serves the site and owns the database writes                      |

The old server is used because the AGY and Codex subscription logins live there. It never writes to the
database directly: everything goes through token-protected import endpoints.

| Cron (IST)                 | Job                                                       |
| -------------------------- | --------------------------------------------------------- |
| 00:30, 06:30, 12:30, 18:30 | `deployment/old-server/collect.sh` (one cycle, publishes) |
| 08:00, 19:00               | `deployment/old-server/digest.sh` (email digest)          |

A cycle takes 3.5 to 4 hours. A lock stops a second cycle starting while one runs.

**Deploying is manual.** `~/hodivo` on the old server is not a git checkout. Merging a pull request
changes nothing there until the files are copied over.

**Needed there, not in git:** `.env` (API keys and the import token), the owner's prompts in
`~/hodivo-data/Prompts.md`, and signed-in AGY, Codex and Kiro command-line tools.

## 4. One cycle (`rotate.py`)

1. **Retry** job files an earlier cycle prepared but could not upload (3 attempts, then left).
2. **Start exam updates** in the background (section 6).
3. **Jobs:** India first, then the next 5 of 36 states and union territories. The position is saved in
   `outputs/rotation.json`, so all are covered over about 8 cycles (2 days). A failed state is tried once more.
4. **Video backfill** for jobs published without videos (2 files per cycle, for up to 3 days).

`--parallel 2` can run two states side by side. It is off until one run shows quality does not drop.

## 5. Jobs, step by step (`run.py`, one area at a time)

### 5.1 Collect (`collect/run.py`)

- Google Trends (through SerpApi, cached 5 hours) gives recruitment-related searches.
- AGY searches twice: **6 openings behind trends** and **6 less-covered openings**. Why split: trends bring
  visitors, but popular jobs would otherwise take every place.
- Each lead is compared with the site's catalogue, and a model is asked only about close candidates.
- A lead with no official notice and no official recruiter site is **held**.
- Code downloads the notice. Gemini and Muse (paid APIs) read it. If the download fails, only Gemini tries.
- **Voting:** most numbers are kept only when two readers agree and one can quote it. Code then looks for the
  value in the page. For a PDF it does not search the text: it requires Muse to agree. Qualification can come
  from one reader, and a missing last date can be taken from a job site's page that states it.
- Held or dropped: last date passed, no title or recruiter, no facts at all, not confirmed open.

### 5.2 Fill and check (`fill/run.py`)

- AGY fills the whole job using the owner's prompt.
- Codex checks it and lists differences. AGY settles them with evidence.
- A disputed value that nobody settles is **removed**, not guessed. The post name is the exception.
- Fallbacks can leave the same model family doing both filling and checking.
- Postponed, cancelled or withdrawn posts are held. The name is read before settling, so rewording cannot
  hide the warning.

### 5.3 Code checks before publishing (`publish/`)

- Same advertisement number twice in a run: the first is kept.
- Deputation or absorption posts are held (only serving staff can apply).
- A post with no detail at all, or past its last date, is dropped.
- Logo: reuse the recruiter's logo from the site, or search; code checks the address is public and the bytes
  are a picture. It does not check whose logo it is.
- Recruiter spelling and search titles are matched to what the importer expects, so it does not refuse them.

### 5.4 Extras (`extras/run.py`)

Syllabus, then videos, study products and previous-year papers, with a 15-minute limit per job.
The limit is checked between steps, so a step already running can go past it.
**A failed extra never blocks the job:** a missing video is better than a missed deadline.

| Extra          | How it avoids invented content                                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Videos         | The model only chooses from real YouTube API results; a second call checks the choice. When the daily search limit is used up, a web search is used                                            |
| Papers         | Searched once per exam (up to 3). Code reads the PDF links off the listing pages and the model picks from them                                                                                 |
| Paper check    | Code opens each PDF and a model reads its text, or a picture of page 1 if it is a scan. Dropped only when it shows another exam or year. Unreadable ones are **kept** and counted as unchecked |
| Cutoffs        | Dropped without a source link                                                                                                                                                                  |
| Study products | Amazon product page when confirmed, otherwise an Amazon search link                                                                                                                            |

Third-party paper links are shown as previews and are never labelled official.

### 5.5 Publish

Jobs first, then papers (they are separate records), then products. `--drop-bad-categories` removes an
unreadable category list so the job still publishes. Without `--publish` nothing is written to the site.

## 6. Exam updates: results, admit cards, city slips (`updates/`)

- Separate from job runs, because an update often belongs to no new job.
- One broad search plus one search for each of the top trends. Why: one long prompt skipped most trends.
- A second model confirms each notice, in batches of 8. Code requires a notice dated within the last 4 days and an HTTPS link that is
  not a home page or a blocked host. A link that is clearly dead (404, 410, refused folder) is held.
- Already published updates are skipped (same recruitment, type and day, or same link, type and day).
- If the published list cannot be read, the duplicate check is skipped and updates still go out. The
  site-rules check on the file does not stop publishing when it fails.

Then each update is linked to its job when the job is known.

There is deliberately **no watcher on official pages**: the owner chose trend-based search, for traffic.

## 7. Models

| Task                | First                | Then                                             |
| ------------------- | -------------------- | ------------------------------------------------ |
| Web search for jobs | AGY (Gemini medium)  | Codex, AGY Claude Sonnet, OpenCode (boxed), Kiro |
| Reading the notice  | Gemini and Muse APIs | -                                                |
| Filling a job       | AGY                  | Codex                                            |
| Checking            | Codex                | AGY                                              |

A model that reports a usage limit is skipped until its reset time, or 30 minutes. AGY runs sandboxed and is
told never to run commands, because a hostile web page could ask it to. That instruction is not a hard block. OpenCode ran
commands on the server without asking, so it runs only as a backup inside a sandbox (`opencode_box.py`).

## 8. When something goes wrong

| Problem                              | What happens                                                                                    |
| ------------------------------------ | ----------------------------------------------------------------------------------------------- |
| One AI is at its limit or fails      | The next model in the list is used                                                              |
| No search model answers              | The area is marked failed. A state is tried once more next cycle; India runs every cycle anyway |
| Model returns junk                   | It is not valid JSON, so the next model is tried                                                |
| Upload fails                         | The job file stays queued and is retried next cycle                                             |
| Two runs at once                     | File locks: the second one exits                                                                |
| Same job found again                 | The collector skips it, and the importer updates rather than copies                             |
| A government site refuses our server | The notice link is kept unless it is clearly dead. We do not pretend to be a browser            |

## 9. What is proven, and what is not

**Measured on the server** (records the site accepted / refused, jobs and papers together):

| Cycle        | Accepted | Refused | Exam updates confirmed |
| ------------ | -------- | ------- | ---------------------- |
| 27 Dec 18:30 | 84       | 27      | 0 (search failed)      |
| 28 Dec 00:30 | 73       | 8       | 6                      |
| 28 Dec 06:30 | 60       | 15      | 4                      |

- Each covered India and 5 states in 3.5 to 4 hours.
- The paid readers cost about $0.002 to $0.02 per area.
- Automated tests cover the rules above (`services/ai/tests/`). They do not test whether a fact is true.

**Why it works:** the pipeline is fixed and each step has a fallback; models are only trusted where code or a
second model can test the answer; extras and single records can fail without stopping the rest; and every
publish path is safe to repeat.

**Not proven, or known to be weak:**

- No one has measured how many published facts are wrong. "Confirmed" is still a model's word for most fields.
- Nobody is told when a run fails or the server is off. Read the log, or run `health.py`.
- Exam update duplicates: the check needs the same link or the same recruitment key **and** day. A model
  invents the key, so the same admit card found at another address was published three times (28 Dec).
- Some posts from general vacancy pages are refused because two recruiters share one PDF.
- Changes merged on 28 Dec (dead-link hold, category fix, paper page check) had not completed a cycle when
  this was written.
- Model tools can read local files on the server, and the pages they open are untrusted.

## 10. Looking at a run

```sh
ssh akash9568 'ls -t ~/hodivo-logs | head'
ssh akash9568 'python3 -' < services/ai/automation/health.py
```

In `~/hodivo/outputs/`, each area leaves `run-<area>-<time>-found.md` (what was found and why it was held),
`-jobs.json` (what was sent) and `-jobs.evidence.json` (what the checker disputed).

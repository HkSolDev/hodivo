# Mock test practice plan

Status: the player split, palette, attempt columns and fixes 1, 2, 3, 4 and 6
are live (2026-12-29). Practice setup (PR 4 server, PR 5 form and "Practise
again") is built, not yet merged. Accuracy by section (step 6) is built, not yet
merged. Retry my mistakes (step 7) is built, not yet merged. Score history, weak areas
and score trend (steps 9 and 10) are built, not yet merged. Time per question
(step 11, nullable `questionSeconds` migration pending) is built, not yet merged.
Marking and cross-tab conflicts are pending.
Parent: [mock-test roadmap](MOCK_TEST_ROADMAP.md). Rules:
[data contract](MOCK_TEST_DATA_CONTRACT.md).

## Goal

A student builds a practice session (sections, number of questions, time) and
can move around it easily on a phone, tablet or desktop.

## Today

Section and topic practice keeps its history link, title and labels across
resume, scoring and retry. A fresh start uses the server's questions. The
player distinguishes retries from untimed attempts, reports answer save status
and retries transient save and time-up submission failures with backoff.

## What students get

### Practice setup

Shown on the section or topic start screen, with that choice already ticked.

- **Sections:** tick one or more of the exam's sections. A topic page keeps its
  topic.
- **Questions:** 10 (preselected), 25, 50, all, or a typed number up to what
  exists.
- **Time:** none, exam pace (preselected), or typed minutes from 1 to 240. Show
  the sum before starting: "25 questions, about 23 minutes".
- **Order:** unseen questions first, then random.
- The last count and time choice is remembered in the browser only.

One countdown covers the whole session. Scoring stays count-only; no exam mark
label is shown on a practice session. "Practise again" reuses the same choices.

**Exam pace** is the exam's overall time divided by its total questions. Each
rule file gets a `totalQuestions` number: section quotas cannot be added up,
because UPSC EPFO sets all but one to zero (that would give 360 seconds a
question instead of 60). An exam without a verified rule offers none or typed
minutes. Section time limits of full papers are ignored.

### Retry my mistakes

For signed-in students, across all finished attempts of one exam. It is separate
from "Retry missed & skipped", which repeats one attempt and includes skips.

**Rules**

- A mistake is a question whose latest answered attempt was wrong.
- One correct answer clears it. No streaks or review dates in the first version.
- A skip changes nothing: it neither adds nor clears a mistake.
- Only finished attempts count, and only questions still in the bank. The session
  shows the current version of each question; old grades are not recalculated.
- Order: the longest-standing mistakes first, so a capped session does not leave
  old ones behind. Count 10 by default, capped to the number of mistakes.
  Untimed by default.

**Screens**

- One page per exam, `/mock-tests/<examKey>/mistakes`: the number of mistakes,
  a count choice and Start. It is `noindex` and needs a registry entry.
- History links to it once per exam; the exam page links to it too. Neither
  shows a count, so opening them reads nothing extra.
- No mistakes left: say so and create no attempt. Signed out: ask to sign in.
- The session is saved with the slug `mistakes`, so its title, resume and
  "Practise again" stay separate from section practice.

**Data**

- No new table or migration. Read the student's finalized attempts for the exam,
  newest first, selecting in SQL only each reviewed question's id and status
  (the stored result also holds long explanations). For each question,
  the first status that is not "skipped" wins. Do not reuse the 50-row history
  query. Add a summary table only if this is measured to be slow.
- The pure rule lives in `mock-practice.ts`, tested without a database.
- Past attempts are read from the replica, so an answer given seconds ago may be
  missing. The sign-in check and the new attempt still use Neon.
- Count and start require sign-in and read only that student's attempts. The
  count route is `private, no-store`.

The chosen count is reduced to the number of mistakes; `checkPracticeCount`
rejects a larger number, so it is not used to cap.

**Reuse:** the create-attempt and sync-outbox transaction,
`useStartAttempt`, `PillGroup`.

**Ideas borrowed (no code copied):** the latest-attempt filter in
[StudentQuiz](https://github.com/studentquiz/moodle-mod_studentquiz) (GPL) and
the separate mistakes set in
[Duolingo](https://blog.duolingo.com/guide-to-duolingo-practice-hub/).
[Anki](https://docs.ankiweb.net/deck-options.html) repeats lapses on a schedule,
which is left for later.

### Accuracy by section

- After any session, list each section as "6 of 10 correct", weakest first,
  skips included in the total.
- Each row has "Practise this", which opens setup with that section ticked.
- Computed in the browser from the result already returned. No new request.

### Question palette

| Screen  | Where the numbers go                                                     |
| ------- | ------------------------------------------------------------------------ |
| Phone   | Bottom bar "Previous · 37/150 · Next"; tap the middle for a bottom sheet |
| Tablet  | Right drawer; stays open in wide landscape                               |
| Desktop | Right sidebar that scrolls on its own and can be collapsed               |

- States: unanswered (outline), answered (check), marked (flag), current (double
  outline). Marked combines with answered or unanswered. Never colour alone, and
  each button has a spoken label.
- Filters: All, Unanswered, Marked, with counts.
- "Mark for review" sits beside the question number and is saved.
- "Review & submit" shows unanswered and marked counts before confirming.
- A five-minute warning is announced on timed sessions.
- Full papers get the same palette. Their timing, section locks and marking do
  not change.

Skipped for now: "not visited" state, hiding the timer, calculator, rank.

Built first (2026-12-29, ahead of the database work): the numbers, the All and
Unanswered filters, the phone sheet, tablet drawer and desktop sidebar, and two
header overlap fixes. The phone trigger sits in the pinned submit bar. Not yet
built: mark for review, the Marked filter, the five-minute warning.

## Data and API

One additive migration on `MockTestAttempt`, all optional:

| Column              | Why                                             |
| ------------------- | ----------------------------------------------- |
| `practiceSlug`      | Names the attempt correctly in history and URLs |
| `durationSeconds`   | The chosen time, so the server enforces it      |
| `markedQuestionIds` | Marks survive refresh and another device        |

- `start` accepts sections, count and time. The server validates them, picks
  the questions and sets the deadline. Without them it behaves as today.
- Chosen sections and count are read from the saved question snapshots, so they
  are not stored twice.
- A retry of missed questions stays untimed.
- Old section attempts keep their wrong name; their original choice was never
  saved.
- Apply the migration to Neon and the replica by hand **before** merging the code
  that uses it. Merging deploys automatically.
- Update the data contract (section practice may be timed) in the same PR.

## Rules the build must get right

- **Deadline:** save, resume and submit share the same deadline calculation.
  A stored `durationSeconds` takes precedence over exam timing. The player uses
  the server deadline. Full-paper scoring and the five-second grace stay intact.
- **Several sections:** today's resolver filters to one section or topic. Load
  the exam's pool, check the chosen sections, then pick. A topic page offers no
  extra sections.
- **Exam pace:** the newest verified rule of that exam, its overall time divided
  by its total questions, for every section. Timed section groups are ignored.
  No verified rule means no exam pace.
- **Seen questions:** those the student answered in any earlier attempt on this
  exam, read from their own attempts. The 50-row history query is not enough.
- **Marks:** the answer endpoint saves only answers. Marking needs its own
  signed-in call that checks the question belongs to the attempt, writes the
  sync outbox event, and returns marks on resume. Test reading them back from
  the replica.
- **Docker:** `deployment/frontend.Dockerfile` copies `src/lib` files one by
  one, so add `mock-practice.ts` there and build the image.

## Rules for practice setup

- `start` accepts `{ sections, count, time }` or `{ mistakes: true, count }`,
  where `time` is `none`, `pace` or typed minutes. The server validates every
  value, picks the questions and rounds pace once to whole seconds. The browser
  never sends question ids. With no body it behaves as today.
- An empty selection is an error. Today an empty id list means "the whole pool".
- Custom sessions use one fixed slug, `practice`, per exam and mistake sessions
  use `mistakes` (slugs may not contain dots). A topic setup is the exception: it keeps its topic slug
  so history, title and "Practise again" keep the topic. Resume loads the saved attempt by its id, so it works
  after the bank changes. The title is built from the saved snapshots.
- The question pool and past answers are read from the replica, so "unseen
  first" is best effort: an answer given seconds ago may repeat.
- Practice is saved with no rule version, so it never gets exam marks. Pace is
  worked out separately from the rule file.
- The server stores `durationSeconds`. The player must show the returned title,
  count and countdown instead of the page's full pool and marking label.
- Code shared with the browser must not import runtime values from
  `mock-tests.ts` or `mock-test-rules.ts`; both read files with `node:fs`.
- No migration is needed.
- "Practise again" reuses the started choices. After a reload they are read from
  the saved attempt, so a ticked section that got no question is not restored; a
  resumed retry takes the remembered count and time.

```text
components/mock-tests/
  player/     attempt state, timer, question card, answer inputs
  palette/    number grid, filters, sidebar and sheet wrapper
  setup/      practice setup form
  results/    results and review
src/lib/mock-practice.ts   pure rules: validate, pick questions, work out time
```

- `mock-practice.ts` is the only place for limits and pace; the browser and the
  server both import it.
- One palette component serves sidebar, drawer and sheet; CSS decides the shape.
- Reuse `ActionButton`, the `button`, `control-pill` and `badge` classes,
  `QuestionDiagram`, and the native `<dialog>` pattern in `sign-in-dialog.tsx`.
- New components stay under 150 lines. No new dependencies.

## Progress tracking

Every submitted attempt is already saved with right, wrong and skipped per
question and section, marks on full timed papers, and its start and finish
times. Students see this on the result screen only; history shows no score.

Built in this order (items 1–4 need no database change; item 5 adds one optional
column):

1. **Score in history:** "18 of 25 correct", or marks on full papers, and time
   from start to finish. It is labelled elapsed time, because untimed sessions
   include breaks. A timed session never shows more than its limit.
2. **Accuracy by section** after a session (described above).
3. **Weak areas, per exam:** accuracy by section over the last 20 finished
   attempts, weakest first, each with "Practise this". Under 10 questions, say
   there is not enough yet. Skips count, as on the result screen. Retries and
   mistake sessions are left out, so repeats do not inflate accuracy.
4. **Score trend:** full timed papers only, same rule version and maximum
   marks, from two attempts, latest 20 per rule. Practice sessions are not comparable.
5. **Time per question:** one nullable `questionSeconds` JSON column on
   `MockTestAttempt` (copied to the replica by `sync-worker.ts`). The player
   counts only while a question is on screen and the tab is visible, sends
   whole seconds along with existing answer, mark and submit requests (no extra
   per-tick call), survives resume and reload, and stops at the deadline. The
   server drops unknown ids and bad values without rejecting the save or
   submit, and checks owner and finalized state. Shown on each review card; old attempts show nothing.

**Cost and failures**

- The stored result also holds long explanations. Select only counts, section
  ids and marks in SQL; never load whole results for a list.
- Read from the replica, only when history is opened. The attempt just submitted
  may take a few seconds to appear.
- Only the signed-in student's own attempts. Older results without marks show
  counts. Old grades do not change if an answer key is corrected.

**Later, needing new data:** percentile (cached totals and enough students to
mean something), streaks and lifetime totals (a summary table once scanning is
measured slow).

**What others show:** [UWorld](https://medical.uworld.com/usmle/features/) shows
subject breakdown, trend, percentile and time per question;
[Anki](https://docs.ankiweb.net/stats.html) computes statistics from one log row
per answer. Ideas only, no code copied.

## Speed

A student should never stare at a blank screen after a tap. Mock test pages show
a loading screen at once, likely next pages and data are prefetched, and heavy
reads are not repeated. Measure before and after; prefetch nothing private for
signed-out visitors.

## Cleanup around mistake retry

A review on 2026-12-29 found the setup, palette and results code tidy, and the
older store and routes not.

Stage 3 keeps `src/lib/mock-test-db-attempts.ts` as the store entry point.
The modules in `src/lib/mock-test-store/` share question lookup, exam details
and attempt ownership checks. `src/routes/mock-tests.ts` handles method,
sign-in and errors. The start, retry and submit flows share
`components/mock-tests/player/attempt-request.ts`.

The exam page already explains the timer choice for section and topic practice
in `components/mock-tests/mock-test-exam-view.tsx`.

## Delivery, one draft PR each

| PR  | Change                                                   | Proof                                                                |
| --- | -------------------------------------------------------- | -------------------------------------------------------------------- |
| 1   | Split the player into folders (live)                     | Done                                                                 |
| 2   | Palette (live)                                           | Done                                                                 |
| 3   | Columns and bugs 1, 2, 3, 4, 6 (live)                    | Done                                                                 |
| 4   | Server: selection, unseen order, pace, timed start       | Selection, pace, validation and deadline tests                       |
| 5   | Setup form with remembered choices, and "Practise again" | Phone and desktop browser run                                        |
| S   | Speed: loading screens and prefetch of the next page     | Load times before and after; browser run                             |
| 6   | Accuracy by section with "Practise this"                 | Result fixtures; browser run                                         |
| 7   | Retry my mistakes                                        | Latest-answer tests; signed-out and empty cases                      |
| 8   | Mark for review and five-minute warning                  | Keyboard check; phone and desktop                                    |
| 9   | Score and time in history                                | Built, not merged; history tests                                     |
| 10  | Weak areas per exam, then score trend                    | Built, not merged; browser run pending                               |
| 11  | Time per question (one new column)                       | Built, not merged; migration pending; save, resume and replica tests |

Bug 5 (conflicting saves across two tabs) needs its own design and is not included. Later: weakest-topic link, then
"review due" for missed questions.

## Research

From an independent reviewer using web search on 2026-12-29. The links were not
opened again by the author.

- [Bluebook](https://bluebook.collegeboard.org/students/tools): skipped and
  flagged questions shown on demand.
- [GRE](https://www.in.ets.org/gre/score-users/transcript/module-a-get-to-know-the-gre-general-test.html):
  answer state and review mark are separate.
- [UWorld](https://medical.uworld.com/ukmla/features/): timed and untimed
  practice.
- [WCAG](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html): colour
  is not the only cue.

Not verified: the current SSC (TCS iON) layout and other sites' phone layouts.
The screen placements above are our design proposal.

## Marks in practice

- A paper with its own rule is scored by that rule. Everything else (section,
  topic, retry and unbound papers) is scored at submit by the latest verified
  rule in `ExamRuleVersion` for the exam whose sections and question numbers fit
  every question (`src/lib/mock-practice-marks.ts`). No fit means counts only.
- Shown as "Marks for these questions", never as a predicted exam score.
  Section cut-offs are not applied to a hand-picked set.
- A rule with per-number weights is used only if the whole source paper keeps
  the official numbering. The repo's GATE EE 2023, 2024 and 2025 copies do;
  2020 and 2026 do not, so they show counts only until replaced.
- GATE EE subject sections (such as `power-systems`) are listed in code as part
  of the Electrical Engineering block, because stored rule rows are immutable.
  An unlisted section gets counts only. Results and topic practice keep the
  subject id.
- Limit: renumbering that stays inside one block cannot be detected.
- A retry keeps the rule of its original paper.
- Attempts finished before this change keep counts only.
- "Retry wrong answers" leaves skipped questions out, like the mistakes list.
- Rule sources: official notices checked on 2026-12-30 confirm SSC CGL Tier II
  (+3/−1) and GATE EE. RRB NTPC could not be verified and UPSC EPFO only partly.
  Older-year SSC papers use the 2024 rule, unconfirmed.
- Next: redesign the history page (resume card, score trend and weak areas per
  exam, then tappable attempt cards with marks, percentage and time).

## Submit and resume (shipped)

- Every submit opens a confirm popup, also when all is answered (PR #250). On
  phones the old warning sat under the bottom menu, so a second tap submitted
  unseen; a timed section change can also alter the counts. When time runs out
  the test still submits by itself.
- The set page offers Resume only for the open attempt that is not a retry,
  filtered before the 50-row limit so an old one is not lost (PR #251). A retry
  is not the paper the student started.
- "Save and exit" does not pause a timed test; a note beside the button says
  the clock keeps running.
- A full paper's start screen shows its length and marking before Start.
- The mistakes page offers Resume for its unfinished session, also when no
  mistakes are left to start a new one.

## Exam page order

- Full papers come first, newest first by sitting date (or cycle year when
  undated). A set under half the size of the exam's largest is listed after
  them as a shorter practice set, so a 7-question set is not the first "timed
  paper". The size rule needs no new data.
- Topics sit in a closed native `details` under each section, so phones are not
  one long list. Links stay in the HTML for search engines.
- The RRB `2024-cbt2-13oct-shift1` set is CEN 05/2024 (cycle 2024), CBT-2, held
  13 October 2025 (official RRB objection notice), shift 1 from its slug.
- Without a stored sitting date, a card keeps the title's own date and notice
  number ("CEN 06/2025") and adds no cycle year.
- Still missing: sets added by import have no stored cycle or date on `main`,
  so they show the exam's latest cycle. The `MockTestSet.paper` column (PR 267)
  fixes this after its migration and a re-import.
- If the mistake count fails, the mistakes page still offers Resume and hides
  Start.
- Still missing: GATE EE 2021 has no metadata entry, so it shows cycle 2026.

## History page

Why: the old list was one line per attempt, with "Resume" or "Review" in the
title and the score hard to find. Trends, weak areas and mistake links stay
above the list.

- Two groups: "In progress" first, then "Finished", each newest first.
- One attempt is one card and one link: title (two lines at most); type and
  date (with the time, India, when unfinished); then the score, or "Tap to
  resume".
- The score is the largest text on a finished card: marks and percent, or
  "correct of total" for count-only results, then the time taken ("1h 58m").
- No attempts: one "Start a mock test" button.
- Not yet: a separate resume card and "Show more" (the list is capped at 50).

Ideas only, no code copied: from the
[Moodle app](https://github.com/moodlehq/moodleapp/tree/main/src/addons/mod/quiz)
quiz attempt summary, state and grade visible on the row itself; from
[NN/g](https://www.nngroup.com/articles/cards-component/), a whole card as one
large tap target.

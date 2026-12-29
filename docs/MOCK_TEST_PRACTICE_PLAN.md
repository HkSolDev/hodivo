# Mock test practice plan

Status: proposed on 2026-12-29, not approved. No code has been written.
Parent: [mock-test roadmap](MOCK_TEST_ROADMAP.md). Rules:
[data contract](MOCK_TEST_DATA_CONTRACT.md).

## Goal

A student builds a practice session (sections, number of questions, time) and
can move around it easily on a phone, tablet or desktop.

## Today

| Area      | Current behaviour                                                    |
| --------- | -------------------------------------------------------------------- |
| Practice  | One section or one topic, every question in it, untimed              |
| Navigator | All question numbers above the question; answered or unanswered only |
| Storage   | Answers, score, start and finish time, retries in `MockTestAttempt`  |
| History   | Last 50 attempts, title and date only                                |
| Code      | `mock-test-practice.tsx` holds the player and results in 1,355 lines |

Bugs found by reading the code (the first also reproduced):

1. A section or topic attempt is saved under the exam's first full paper, so
   history shows the wrong name (`src/lib/mock-test-db-attempts.ts:711`).
2. Resuming untimed practice says "Retry missed & skipped" and loses section and
   topic names.
3. A failed automatic submit at time-up is not retried.
4. A failed answer save can be silent.
5. Two open tabs can overwrite each other's answers.
6. A new attempt shows the questions loaded with the page, not the ones the
   server just returned.

## What students get

### Practice setup

Shown on the section or topic start screen, with that choice already ticked.

- **Sections:** tick one or more of the exam's sections. A topic page keeps its
  topic.
- **Questions:** 10, 25, 50, all, or a typed number up to what exists.
- **Time:** none, exam pace (default), or typed minutes. Exam pace is the number
  of questions times the paper's own time per question, taken from its rule
  file. Show the sum before starting: "25 questions, about 23 minutes". An exam
  with no rule offers none or typed minutes.
- **Order:** unseen questions first, then random.

One countdown covers the whole session. Scoring stays count-only (correct,
incorrect, skipped); exam marks stay on full papers.

No new URL is added, so sitemap and indexing do not change.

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

One migration on `MockTestAttempt`, all optional:

| Column              | Why                                             |
| ------------------- | ----------------------------------------------- |
| `practiceSlug`      | Names the attempt correctly in history and URLs |
| `durationSeconds`   | The chosen time, so the server enforces it      |
| `markedQuestionIds` | Marks survive refresh and another device        |

- `start` accepts sections, count and minutes. The server validates them, picks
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

- **Deadline:** saving, resuming and submitting currently work out timing from
  the exam rule. All three, and the player, must use `durationSeconds` for
  practice sessions. Full-paper locks and marks stay as they are.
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

## Code layout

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

## Delivery, one draft PR each

| PR  | Change                                             | Proof                                        |
| --- | -------------------------------------------------- | -------------------------------------------- |
| 1   | Split the player into folders; no behaviour change | Existing mock tests pass; local browser run  |
| 2   | Migration and bugs 1, 2, 3, 4, 6                   | Failing tests first, then pass               |
| 3   | Practice setup: sections, count, time              | Selection and deadline tests; browser run    |
| 4   | Palette and mark for review                        | Keyboard check; phone, tablet, desktop shots |
| 5   | Score and time taken in history                    | History tests                                |

Bug 5 needs its own design and is not included. Later: weakest-topic link, then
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

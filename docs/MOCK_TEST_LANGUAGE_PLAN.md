# Mock test plan: clean text, then Hindi

Hindi went live on 2027-01-01. How it was done and why:
[MOCK_HINDI_HOW_IT_WAS_DONE.md](MOCK_HINDI_HOW_IT_WAS_DONE.md).

Started 1 January 2027. This is the plan we follow. To change it, agree the
change first, then edit this file in the same commit.

**Agreed** means Hemant chose it. **Proposed** means it was suggested and still
needs Hemant's yes before it is built.

## Goal

Students read mock tests comfortably and can choose English or Hindi. English is
the default. More languages can be added later.

Mock tests come first. Corporate pages come later.

## Agreed

| Topic             | Decision                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| First language    | Hindi, because many exam students study in Hindi                                                                 |
| Translation       | Translate once, check, store. No translate-on-the-page tool                                                      |
| Storage shape     | Keyed by language code (`hi`, later others)                                                                      |
| Switching         | Answers and timer do not change. Option A stays option A                                                         |
| Loading           | English and the chosen language load together                                                                    |
| Technical terms   | Hindi with the English term in brackets                                                                          |
| Not translated    | English grammar, spelling and vocabulary questions; diagram images                                               |
| Hindi style       | Everyday, easy Hindi, not bookish                                                                                |
| No Hindi yet      | The language button is not shown                                                                                 |
| Report            | A button: "This translation is wrong"                                                                            |
| Screens           | Must work well on phones                                                                                         |
| Timer             | At the top, not only in the bottom bar                                                                           |
| Text              | Clean up broken text, and improve question and answer text in English too                                        |
| Who does the work | Teammate AI agents. The checker is a different model from the author. Reviewers of the result: Hemant and family |

**Language switch (agreed 1 January 2027):** one language at a time. "My
language" in the top bar is remembered on the device, and "See in English" on a
question changes that question only.

## Built so far (locally, 1 January 2027)

- Column `MockQuestion.translations`; the translation is hidden when its
  English changes.
- `POST /api/admin/mock-translations` (ingest token) with
  `{ "language": "hi", "questions": [{ id, sourceHash, prompt, options }] }`.
  Load a paper: `node --import tsx scripts/import-mock-translations.ts <folder>`.
- Practice screen: English / हिंदी switch and "See in English". It shows when
  any question in the attempt has Hindi. Attempts started earlier stay English.
- Not built: Hindi on results and mistakes review, the report button.

## Proposed, not confirmed

- **Table later:** move translations out of the column if there are many
  languages or a human review queue.
- **When to show the button:** only when every question in the test that needs
  Hindi has an approved translation.
- **Review and mistakes pages:** same switch, after the practice screen.
- **Text settings to test with readers:** Noto Sans and Noto Sans Devanagari,
  17px, line spacing 1.6 (English) and 1.7 (Hindi), left aligned, about 70
  characters per line.

## Stored shape (proposed)

```json
{
  "hi": {
    "prompt": "…",
    "options": { "a": "…", "b": "…" },
    "explanation": "…",
    "sourceHash": "…",
    "status": "approved"
  }
}
```

- The answer key and option order live only in the English question.
- `sourceHash` is a fingerprint of the English text. If English changes, the old
  Hindi is hidden until it is redone.
- Missing or unapproved Hindi shows English.

## Stages

Finish one stage, show Hemant, then start the next.

| #   | Stage                                                        | Done when                                       | State       |
| --- | ------------------------------------------------------------ | ----------------------------------------------- | ----------- |
| 1   | Clean English text: broken lines, spacing, size and layout   | Tests pass and Hemant approves before and after | To approve  |
| 2   | Find and fix other text problems (symbols, tables, passages) | Audit findings sorted; chosen ones fixed        | Audited     |
| 3   | Timer at the top (its own small PR)                          | Visible while scrolling, on phone and computer  | Not started |
| 4   | Hindi quality test: 50 mixed questions, no app changes       | Error counts seen, translator chosen            | Not started |
| 5   | Storage and import API with checks                           | Bad translations are rejected; reruns are safe  | Not started |
| 6   | Language switch on the practice screen                       | Works locally, answers and timer unchanged      | Not started |
| 7   | One full paper in Hindi, with the report button              | Live, and readers have tried it                 | Not started |
| 8   | Remaining papers, then review and result pages               | Each batch passes the checks                    | Not started |

Clean English comes before translation: changing English later makes its Hindi
outdated.

## Stage 2 findings (audit of the repo files, 1 January 2027)

The audit read 1,840 questions in 18 files. It did not run the app, check answer
keys or compare with official papers. Counts are minimums. Ordered by harm.

| Problem                                                  | Questions  | Fix                                                          |
| -------------------------------------------------------- | ---------- | ------------------------------------------------------------ |
| Matrices lost their brackets (`gate-ee-2026-q42`, `q43`) | at least 2 | Correct from the official paper; keep line breaks in options |
| Maths commands shown as typed, such as `\gg` (GATE 2026) | at least 8 | Correct the stored text                                      |
| `SubQuestion No : 30` left inside the question           | 104        | Remove that line                                             |

## Stage 2: the permanent fix, for every paper

Agreed: fix all questions, not only the ones already found. Likely cause (not yet
traced for each paper): turning PDFs into plain text flattens matrices, tables
and fractions.

1. **Read the page as a picture.** An AI that reads images copies each question
   from the original paper, with maths written as LaTeX.
2. **Check before saving.** The import holds back obvious faults
   (`SubQuestion No`, stray `\`). A second AI compares the displayed question
   with the original page. Held questions are listed; the rest of the paper loads.
3. **Display maths properly** with KaTeX (a new dependency, justified by the
   broken matrices).
4. **Let students report** with "Something is wrong" on every question.

Limits: AI can still misread a page. Keep code checks few; the AI does the
judging.

Originals found on Hemant's Mac (`~/Downloads/EE`): GATE EE 2007–2025. The GATE
EE 2026 paper is not there, and originals for SSC, RRB and UPSC have not been
located yet. A question is not rewritten without its original.

Order: one trial paper, Hemant checks it, then the other papers.

## Live replica check (1 January 2027, read-only)

Live has 4,580 questions; the repo files have 1,840. Of the 4,492 used in tests,
pattern counts show 793 with a line break inside a sentence (some may be
intended), 300 with a space before punctuation and 107 with `SubQuestion No`.
`gate-ee-2026-q42` and `q43` are in no live test: the live 2026 set uses `-v2`
questions, which have not been checked.

So cleaning at import is not enough. Most live papers have no file in the repo
and need a one-time, reviewed cleanup of the database through an API.

## One paper at a time (agreed 1 January 2027)

Nobody can read 4,500 questions, so AI checks every question and a person reads
only what is flagged. Cleaning and translation run together, cleaning first.

1. Clean the paper's English (code, then repair what is flagged).
2. Translate with [the translator prompt](MOCK_HINDI_TRANSLATE_PROMPT.md).
3. Code checks: every question present, same option ids, no lost numbers.
4. A different model family runs [the checker prompt](MOCK_HINDI_CHECK_PROMPT.md):
   it solves from Hindi alone, compares with the key, then compares meaning.
5. The translator fixes flagged questions; the checker rechecks only those.
6. Hemant and family read the flagged ones and 10 random ones.
7. A paper moves on only with no open blocker or major problem.

First paper: SSC CGL 19 January 2026, Tier II Paper 1. Files only, in
`outputs/hindi/`; no database or live change.

## Small fixes (agreed 1 January 2027)

- The timer bar stays at the top while the question scrolls.
- One question palette for every exam, with the colours of the SSC exam screen:
  grey not visited, red not answered, green answered, purple marked, purple
  with a green tick answered and marked.
- The timer is a large pill: blue, then amber in the last 5 minutes, then red
  in the last minute.
- Phones: the "Question 1/52" button that opens the question list sits in the
  top bar beside the timer; only "Review & submit" stays at the bottom.
- Results: buttons to show All, Correct, Incorrect or Skipped; green, red and
  grey stripes and badges; tinted answer rows; Retry is the main button.

## Translation checks

1. Official Hindi from the exam paper is used where it exists.
2. Code rejects changed numbers or formulas, or a missing option.
3. A second model checks the meaning, especially "not", "only" and "incorrect".
4. A person reads the flagged ones plus a random sample.

## Cases to handle

| Case                                                 | What to do                                   |
| ---------------------------------------------------- | -------------------------------------------- |
| One correct or several correct answers               | Translate text only; grading uses option IDs |
| Number input                                         | Translate the question; digits stay 0–9      |
| Statement-based, "Both A and B", "None of the above" | Keep numbering and option order              |
| Shared passage                                       | Same Hindi in every question that uses it    |
| Match the following                                  | Keep the A–D and 1–4 labels                  |
| Code in a question                                   | Keep line breaks, fixed-width font           |
| Past attempts                                        | Review shows the text the student saw        |
| Replica database                                     | Confirm the new column reaches it            |
| Screen readers                                       | Mark Hindi text `lang="hi"`                  |
| Official exams say English is final if unclear       | Show the same note                           |

## Still to research

- Wording and font that readers prefer. Show them two or three styles.
- Official Hindi papers, for the words students already know.
- SSC and RRB rules and exam screen fonts. No official source found yet.
- The translator's accuracy on our own questions.

## Later, not in this plan

Corporate pages, languages other than Hindi, and choosing a language from the
visitor's location.

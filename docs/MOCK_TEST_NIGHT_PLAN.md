# Mock test overnight plan (2026-12-29)

## The brief, rewritten from the developer's request

Take over the mock test work and lead the team overnight.

1. Finish the features in the [practice plan](MOCK_TEST_PRACTICE_PLAN.md).
2. Make the pages fast: find why they are slow, fix it, show before and after.
3. Make them clean and easy on phone, tablet and desktop, in a calm Apple-like
   style, with shared light components.
4. Keep the code short, reusable and organised. Comment why, not what.
5. Learn from the best platforms and open-source projects. Note where each idea
   came from and why it was chosen. Copy no code.
6. Then collect previous-year papers and official answer keys for the major
   coming exams, including RRB Station Master, with diagrams where needed.

## Limits

- **No merge, deploy, live database change or paper publishing.** Everything
  waits as draft pull requests for approval in the morning.
- Official sources and official keys only for anything marked official.
- No new dependencies. No `.env` contents or private data to any model.
- Claude usage is at about 75%: teammates on other accounts do the work, and
  Claude plans and checks. Quality checks are never skipped to save usage.
- One code writer at a time. Research and review may run alongside.

## Every stage

Failing test first; all mock tests; `pnpm typecheck`, the Next type check, lint,
Prettier and a production build; browser check at 390, 768 and 1280 wide;
review by a different model family; docs updated; one draft pull request stacked
on the previous one.

## Stages, in order

| #   | Stage                                                              | Writer (first choice)     | Review | Status  |
| --- | ------------------------------------------------------------------ | ------------------------- | ------ | ------- |
| 1   | Accuracy by section, "Practise this"                               | Claude Sonnet             | Gemini | Done    |
| 2   | Speed: light start screen, one fetch, read only picked questions   | GPT-6.2 Sol (Codex)       | Codex  | Checked |
| 3   | Cleanup: shared store functions, route wrapper, fetch helper       | GPT-6.2 Sol               | Gemini | Done    |
| 4   | Retry my mistakes                                                  | Claude Sonnet             | Gemini | Built   |
| 5   | Design pass on all mock screens, after UI research                 | GPT-6.1 Terra             | Gemini | Done    |
| 6   | Mark for review, five-minute warning                               | GPT-6.1 Terra             | Gemini | Done    |
| 7   | Score and time in history, weak areas, trend                       | GPT-6.2 Sol               | Gemini | Done    |
| 8   | Time per question (migration written, not applied)                 | GPT-6.2 Sol               | Gemini | Done    |
| 9   | Papers: coming exams, official PDFs and keys, one draft paper each | Paper tool, AGY, OpenCode | GPT    | Running |

If a model is out of quota, take the next one in
[model routing](agents/MODEL_ROUTING.md); the reviewer stays in another family.

## Papers stage

- List coming exams with official links, then pick by likely number of students.
- One paper per exam first, then older years back to 2016 where official papers
  and keys exist.
- Run the extractor, check every answer against the official key and the import
  schema, and open the review page for diagrams.
- Keep PDFs and drafts out of git. Report what could not be found or verified.

## Stop and report

A test that cannot be fixed cleanly, a choice that changes architecture or cost,
a denied permission, or no model left with quota. Skip that stage, note why and
continue with the next one that does not depend on it.

## Log

Add one line per finished stage: pull request, what changed, what is unverified.

- Stage 1: accuracy by section on every result screen. Unverified: real backend,
  production prefetch, screen reader, Back after "Practise again" in a browser.
- Stage 2 (local worktree): [setup summaries](MOCK_TEST_DATA_CONTRACT.md#practice-setup-api)
  reduced a seven-question paper from 3,859 to 1,514 JSON bytes. Starting ten
  SSC CGL quantitative questions used to read 1,134 full rows. It now reads
  237 IDs and sections, then ten full rows. Both measurements used local
  PostgreSQL fixtures. A local production build with a synthetic backend
  served three visits from one set read. After a withdrawal notification,
  the next visit showed the missing-paper page. Live latency and CDN
  invalidation remain unverified.
- Stage 2 (#241): light set page, short public caching. Live speed unmeasured.
- Stage 3: store split into `src/lib/mock-test-store/`. Codex quota ran out until
  4:39; stage 4 moved to Kiro.
- Stage 4 (local, branch `mock-retry-mistakes`, not committed): mistakes page,
  links from the exam page and history, `mistakes` slug reserved. Browser run
  used a fake backend. Unverified: review by another family, real backend and
  replica, Docker image, links on the exam and history pages in a browser.
- Stage 4: retry my mistakes, written by Claude Sonnet. Unverified: real replica,
  exam and history links in a browser. Next code stages wait for Codex (4:39);
  paper source research runs meanwhile.
- Stage 6: mark for review and five-minute warning, written by Gemini. GPT review fixed
  four bugs. Unverified: screen-reader speech, live replica.
- Stage 5: design pass. Unverified: loading stability, full contrast check, the
  last four review fixes in a browser, real devices.
- Stage 7: history scores, weak areas, trend. No index added (needs a migration).
  Unverified: browser run, real data volume.
- Stage 8: time per question, written by Gemini, reviewed by Claude. **Apply the
  `questionSeconds` migration to Neon and the replica before merging.**
- Stage 9: GATE EE 2024 (63 questions) and 2026 (64) extracted with Gemini,
  keyed from the official final keys, proofread against the page images by
  Claude. Marks-to-all questions are left out. Import dry run passed. Nothing
  uploaded, published or committed; the files are outside git.
- Watch for: diagram page set to 1, and negation bars read wrongly in logic
  questions. Both happened and were fixed by proofreading.
- The runbook's `gemini-2.5-flash` returned 404; `gemini-3.8-flash` worked.
- Not done: other exams. The repo already holds some SSC CGL, RRB NTPC and
  UPSC EPFO papers. No public official archive was found for RRB, SSC, IBPS or
  SBI (unverified), and reuse terms need the developer's decision.


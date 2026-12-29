# Hodivo mock-test roadmap

Mock tests support Hodivo’s government-job discovery product. The student should be able to find the right paper from an exam or paper page, sign in, finish the test, understand the score, and return to practise mistakes. Add one complete improvement at a time.

This is the planning and handoff document. The [data contract](MOCK_TEST_DATA_CONTRACT.md), [SEO policy](SEO_DISCOVERY_ARCHITECTURE.md), [database routing](SLAVE_DB_AND_SYNC.md), and [coding standard](CODING_STANDARD.md) govern implementation. Record an approved contract change in its source document before implementing it.

Proposed next work on practice setup and navigation: [mock test practice plan](MOCK_TEST_PRACTICE_PLAN.md).

## Problems worth solving

| Student problem                                             | Product response                                                                                                                         | Evidence or validation                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “Will this prepare me for my actual exam?”                  | Show paper origin, cycle, sitting, completeness, timer, and answer-key status before start.                                              | [SSC](https://www.reddit.com/r/SSCCGL/comments/1tgek20/olive_board_vs_test_book_mocks/), [RRB](https://www.reddit.com/r/RailwayExams/comments/1ya4xtd/is_testbook_mock_irrelevant_or_useless/), [EPFO](https://www.reddit.com/r/UPSC/comments/1wpivfd/upsc_epfo_test_series/) |
| “Why did I get this score, and what should I practise?”     | Show marks earned and lost, explain the answer, and offer a retry of wrong and skipped items.                                            | [SSC candidate retrospective](https://www.reddit.com/r/SSCCGL/comments/1y8kwfa/from_failure_in_ssc_cgl_2024_to_a_top_rank_in/)                                                                                                                                                |
| “I’m preparing for EE. Where is my paper?”                  | Browse family → discipline or exam → stage → year and sitting. Link PDF and test for the same verified sitting.                          | Test whether students can find GATE EE and Mechanical, SSC stages, and the right RRB sitting from both entry points.                                                                                                                                                          |
| “Can I finish later, see improvement, or compare my score?” | Resume saved work, show private history, then pilot fair paper-level ranking.                                                            | Test refresh and device changes. Validate whether students actually use history and want to share a score.                                                                                                                                                                    |
| “Does the test handle the answers and tools I need?”        | Support GATE-style numeric ranges and exact multi-select scoring. Validate demand for a calculator against the official exam experience. | [GATE discussion](https://www.reddit.com/r/GATEtard/comments/1pfsi3s/im_able_to_solve_pyqs_but_the_test_series/)                                                                                                                                                              |

These discussions are qualitative evidence. Competitive gaps and reasons for returning are hypotheses to test in student sessions. Ask users to find a paper, complete or resume it, explain their score, and start a retry. Track paper-to-start, start-to-result, result-to-review, retry completion, and seven-day return where approved. Use aggregate events without answers, identities, or eligibility data.

## All-India research and Hodivo baseline · 18 December 2026

The initial scope is Indian recruitment and related qualifying exams across central and state bodies. GATE EE is a scoring pilot. Each eligible paper needs its own exam, stage, cycle, sitting and language, plus the source and rule version used to score it.

| Signal                                                                                                                                                                                                                                                                                                                                                                                                                                                             | What to check in Hodivo                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SSC candidates report that mock difficulty and topic balance can differ sharply from recent papers. Railway candidates value previous papers and chapter-wise practice. [SSC discussion](https://www.reddit.com/r/SSCCGL/comments/1tzex0d/major_platforms_live_mock_scores/) · [RRB discussion](https://www.reddit.com/r/RailwayExams/comments/1ya4xtd/is_testbook_mock_irrelevant_or_useless/)                                                                    | Find the exact sitting and identify whether it is a verified previous paper, a derived set or topic practice. Show how many of the original questions are playable.                                                        |
| A banking candidate described being able to solve questions untimed but struggling under a sectional timer. IBPS publishes section-specific timings for PO prelims. [Banking discussion](https://www.reddit.com/r/bankingexam/comments/1sc7owt/need_advicehelp_from_people_scoring_well_in_mocks/) · [IBPS notice](https://www.ibps.in/wp-content/uploads/Detailed-Notification_CRP-PO-XV_10.7.25.pdf#page=5)                                                      | Show time per section and verify navigation, section closure and refresh against the exact exam stage. Keep untimed practice identifiable.                                                                                 |
| A UPSC candidate described spending hours reviewing mistakes manually. UPSC archives distinct Prelims papers. [UPSC discussion](https://www.reddit.com/r/UPSC/comments/1ojsdkd) · [UPSC paper archive](https://www.upsc.gov.in/exam-documents/question-papers/?field_exam_name_value=civil+services+preliminary+)                                                                                                                                                  | Make marks and missed questions easy to trace and retry. Treat CSE GS and CSAT as distinct papers with their own rules.                                                                                                    |
| Railway discussions surface demand for English-medium preparation. State and teaching coverage needs direct learner validation. TNPSC and CTET provide official key archives for source checks. [Railway discussion](https://www.reddit.com/r/RailwayExams/comments/1yfkz4w/best_online_course_for_rrb_ntpc_station_master/) · [TNPSC keys](https://tnpsc.gov.in/English/answerkeys.aspx) · [CTET final keys](https://ctet.nic.in/previous-year-final-answer-key/) | Check paper language in discovery, audit question alignment across official language versions and flag missing versions before start. Test one state paper and one teaching paper for source availability and reuse terms. |
| Students describe blank start screens and unexpected logouts on other mock platforms. [Banking discussion](https://www.reddit.com/r/bankingexam/comments/1w1hpof/testbook_app_glitch_solution/) · [SSC discussion](https://www.reddit.com/r/ssc/comments/1wkrtra/testbook_automatic_logout/)                                                                                                                                                                       | Attempt a disconnect, refresh and sign-in expiry on mobile. Record which answer persisted and whether recovery preserved the deadline.                                                                                     |

The discussions identify failure modes to investigate. They do not measure national prevalence. Defence, additional state languages and teaching candidate workflows still need direct evidence.

- **Live public catalogue.** [Hodivo mock tests](https://hodivo.app/mock-tests) showed SSC CGL, SSC GD, RRB NTPC Graduate, UPSC EPFO and GATE EE. It also showed “Timed papers · Official keys”. The catalogue component derives that label from `exam.isTimed`, so the text alone cannot establish final-key provenance.
- **Current checkout.** The existing runner includes timed section groups, section scores and a separate missed/skipped retry. The checked-in rule files cover SSC CGL Tier II Paper I, RRB NTPC Graduate CBT 1 and UPSC EPFO RT. Reuse these paths when evaluating a new scheme. The data contract records remaining persistent question metadata gaps for translation groups, passages and diagrams.
- **Next evidence.** Run the Level 0 matrix on the five live entries. First reproduce the provenance label issue with a timed set whose key is unverified. Then test the exact sitting from PDF to review, including interrupted save and retry. Before choosing the next expansion, compare one official banking sectional scheme and one regional-language paper against the current runner and import contract.

## Implementation sequence

### Level 0 · Establish the baseline

- [ ] Test discovery, sign-in, start, save, resume, expiry, submission and review on mobile and desktop. Sample SSC CGL, SSC GD, EPFO, RRB NTPC and GATE EE. Record paper IDs, environment, observed failures, and student impact.
- [ ] Compare catalogue labels to each set’s actual timer and source metadata. Capture a failing regression for the catalogue badge that currently infers official keys from timing.
- [ ] Document the existing attempt/history, rule and catalogue capabilities from the checkout and public readback. List the next smallest fix and its owner.

### Level 1 · Find and trust the paper

- [ ] Group existing catalogue entries by exam family and show discipline or exam choices, such as GATE → Electrical / Mechanical and SSC → CGL / GD. Display only available branches. Reuse existing exam keys and canonical URLs. Introduce a family URL only when it has enough standalone content and passes SEO review.
- [ ] Connect `/papers` and `/mock-tests` through the exact verified sitting. Show the PDF and practice actions separately. Keep cycle year, date and shift distinct. Show timer, origin, key status and available versus original question counts independently.
- [ ] Anonymous users can browse public landings. Starting a paper or practice requires a server-verified session. Sign-in returns the user to the chosen paper. Start the clock only after an explicit authenticated start.

### Level 2 · Make attempts dependable

- [ ] Reuse current answer-save, attempt, timer and history flows. Show whether an answer is saved and allow recovery from interrupted requests. Resume the same attempt across devices, with the server deadline and saved state authoritative.
- [ ] Keep keyboard navigation, focus, question status and readable controls usable on mobile. Use text as well as colour for status. Confirm save/finalize ordering, duplicate submission handling, owner isolation and stable review after refresh.

### Level 3 · Score correctly and help students improve

- [ ] Extend the existing scorer through failing tests first. Cover MCQ with multiple individually accepted choices, MSQ with complete exact-set matches, and NAT with inclusive decimal ranges, including disjoint ranges. Cover blank responses, per-question 1/2-mark awards, MCQ penalties, zero penalty for MSQ/NAT, and final-key MTA or dropped handling.
- [ ] Verify the marking rules per sitting. For GATE use exact scaled integers for thirds and preserve official NAT precision. Bind every attempt to its exact question/key revisions and rule version so corrections cannot silently change past results. Preserve existing scoring behaviour for other exams.
- [ ] Explain the score per question and section. Show the student response, accepted answer, marking decision and an original worked explanation where available. Give wrong/skipped filters and a separate untimed retry. Untimed practice can report counts and accuracy under the current contract.
- [ ] Show private history and compare earlier and newer attempts with context. Label first attempt, repeat attempt and targeted practice. Compare scores only where paper and scoring rules match. Pilot one verified GATE EE sitting and regress existing exam types before expanding.

### Level 4 · Pilot a paper leaderboard

- [ ] Start with a signed-in leaderboard on one complete, verified timed paper. Proposed policy for review is opt-in publication under a moderated alias, one first eligible finalized score per account per paper revision and rule version, and shared rank for equal marks (1, 2, 2, 4). Scores stay private by default. Show cohort size and let users withdraw.
- [ ] Cohorts share the same paper, score rules, timing conditions and question snapshot. Retries and untimed practice stay in private progress history. Avoid mixing shifts, practice sets, scoring revisions or different time allowances. Label ranks as Hodivo cohort ranks.
- [ ] Compute rank from server-finalized results. Test consent, withdrawal, owner isolation, tie handling, double submission, corrections and abuse reporting. Display when standings last refreshed and keep results private until leaderboard eligibility and consent resolve.

### Level 5 · Add exams repeatably

- [ ] Run the intake checklist below for every new exam, discipline, cycle or sitting. Reuse rules only when the official scheme matches. Ship a new exam through an end-to-end student attempt before processing its next batch.
- [ ] Review learner feedback and drop-off after each release. Keep an evidence queue for calculator fidelity, more languages, deeper pacing insights, and practice recommendations. Build them when a recorded student problem warrants the work.

## Content and collection rules

- [ ] New previous-year content uses official questions, with reuse permission or terms checked for the intended publication. Use official answer keys for scoring and ranking. Preserve existing derived material under accurately labeled practice. A correct independent solution remains derived.
- [ ] Prefer official structured data or text-layer PDFs. A mirror may locate or cross-check a document where access permits. Confirm the actual question, options and key against official material. Search results, screenshots without provenance, and pasted coaching copies are leads. If the source cannot be verified, hold the item.
- [ ] Split by year and sitting. Record paper code, stage, cycle, date, shift, official paper/key/brochure URLs and page or row references. Compare the official question number, original order, options, type, weight, and final answer. Keep the exact MTA/dropped instruction and numerical ranges.
- [ ] Record missing, ambiguous and image-dependent questions by original number. Hold image-dependent questions until required media are verified, accessible and approved for reuse. Do not count an excerpt as a complete paper or give it a ranked full-paper cohort.
- [ ] Validate stable IDs, translations, duplication across sets, accepted options/ranges, and counts before review. Route conflicting items to a reviewer. Keep raw sources and neutral extraction separate from import fixtures. Adapt to the approved schema only after review, then dry-run before authorized publication through the admin API.

### Paste-ready prompt for the collection tool

> Collect official previous-year questions for **[exam, discipline, stage, years and sittings]**. Read `docs/MOCK_TEST_DATA_CONTRACT.md` and report schema gaps. Split the work into one batch per sitting. Return standalone draft JSON files and a manifest for each batch in an output folder agreed with the reviewer.
>
> Locate the official organizing body’s question paper, final answer key and marking instructions. Prefer official digital data or text-layer PDFs. Verify access and reuse terms. Record exact source URLs, paper codes, date, cycle, shift, and evidence pages or rows. If a required source is missing, report the missing source and hold that sitting. Preserve exact wording, symbols, option order and printed question numbers. Never reconstruct text from memory or fill a gap from a coaching copy.
>
> For each item return its original number, section, question type, mark weight, exact prompt and options, and exact key evidence. Distinguish MCQ alternatives where any one listed answer earns marks from MSQ requiring the full set. Preserve every NAT range endpoint as a decimal string. Preserve the official MTA/dropped instruction. Use official_final only for exact final-key matches. Flag missing figures, unclear math, ambiguous mappings, and provisional keys. Keep exclusions by number with reasons, and reconcile included and excluded numbers to the source. Write any explanations independently.
>
> If the current importer cannot represent an answer, preserve it in the draft and flag the gap. Return file paths, counts by status, source URLs, unresolved questions, and verification performed. Do not import, edit staging or database files, publish, commit, push, or deploy.

## Release checklist · SEO, access, and speed

- [ ] Public catalogue, exam and eligible set landings provide server-rendered descriptions, real crawlable links, breadcrumbs, canonical metadata and structured data. Use the shared eligibility rule in `lib/seo-registry.ts` for indexability, sitemap and IndexNow. Keep thin pages out and education pages outside Google Indexing API submissions.
- [ ] Check public HTML while signed out, canonical and robots directives, related links, sitemap entries, and private-route exclusions. After an authorized release confirm admin publish → outbox → Redis → replica → ISR/sitemap → eligible IndexNow submission. Record submission separately from search indexing.
- [ ] Cache anonymous, user-independent summaries and static assets using existing ISR/CDN policy. Version public media and cache it only where reuse allows. Keep account HTML, attempts, answers, history and leaderboard responses private and `no-store`. Load the interactive exam bundle and required media when the user starts. Paginate history and ranks. Measure mobile load and start latency before adding caching infrastructure.
- [ ] Validate owner and session server-side. Keep answer keys out of active-attempt payloads. Use existing primary writes and atomic outbox, event-driven Redis sync and replica reads. Verify owner isolation, replica lag and refresh behaviour against distinct primary/replica clients following the routing contract.
- [ ] Run focused tests and record baseline failure, fix, regression coverage, browser evidence, rollout state and next step. A live release is a separate verification from local completion.

## Handoff record

Update this section after each completed slice. Record level, owner, date, decision, touched paths, verification evidence, outstanding blockers and next action. Keep pending checklist items open until there is evidence.

Use the [local development stack and dummy student sign-in](LOCAL_DEVELOPMENT.md#sign-in-as-the-dummy-student) for baseline testing.

### Local browser baseline · 18 December 2026

Chrome at 1440 × 900 and 390 × 844. From the catalogue, opened the exam page and followed its first sitting link. On each of the four seeded entries, start and answer save returned HTTP 200. Refresh restored the saved answer. Submission opened the review, and refresh reopened the submitted result.

| Exam              | Seed source paper ID                 | Sitting slug                          | Available questions and mode |
| ----------------- | ------------------------------------ | ------------------------------------- | ---------------------------- |
| GATE EE           | `gate-ee-2023`                       | `2023`                                | 17, untimed                  |
| RRB NTPC Graduate | `rrb-ntpc-graduate-2025-cbt1-shift1` | `2025-cbt1-16mar-9am`                 | 98, untimed                  |
| SSC CGL           | `ssc-cgl-2022-t2-p1-20230302`        | `2022-tier-2-paper-1-2023-03-02`      | 139, timed                   |
| UPSC EPFO         | `upsc-epfo-2023-apfc`                | `2023-apfc`                           | 120, timed                   |
| SSC GD            | `ssc-gd-2025-cbt-p1-20250207-s1`     | `2025-cbt-paper-1-2025-02-07-shift-1` | 75, untimed                  |

- Profile history showed reviewed sittings for all four exams. A review opened from history on mobile. A signed-out visit to the same review URL showed the sign-in prompt.
- One direct visit to GATE EE 2023 issued two successful start requests with distinct attempt IDs in local Next.js development. Profile history also showed extra Resume rows alongside completed reviews. Check start behavior next so one visit creates one attempt.
- The result screen showed “Derived answer” for all four sets, including the EPFO fixture whose paper metadata is marked verified. Check question-level answer provenance before changing the review label. The RRB sitting ran untimed, so this run provides no evidence for RRB pacing.
- The explicit Start button replaced the automatic start request. On localhost, a direct visit sent zero start requests, a double-click sent one, and opening Resume from history restored the saved answer under the same ID. The two render regressions failed before the change and passed after it.
- Review now shows **Correct answer** and the existing explanation when available. The sitting list shows when key verification is pending.
- The SSC GD PDF-to-mock link passed locally. Exact PDF matches for the other families remain open. The one-minute localhost EPFO fixture verified answer save, reload and resume on the same attempt, expiry after closing the tab, and a separate missed-question retry with the original review preserved. History showed Resume until the expired attempt was reopened and finalized.

### SSC GD source and local import

The existing SSC GD set came from the sibling `aptus-ui` checkout under `content/mock-tests/papers/ssc-gd-2025-cbt-p1-20250207-s1.json`. Its matching manifest in `content/mock-tests/manifests/` records the source links and five image-dependent questions omitted from the 80-question sitting. Imported the set through the localhost admin API in count-only mode. The manifest records agreement across three reproductions and marks the answer source as derived. Chrome at 1440 × 900 and 390 × 844 verified start, save, refresh, resume, submit, review and history readback for this sitting.

The [SSC GD paper seed](../content/exam-papers/ssc-gd-2025-02-07-shift-1.json) records the exact mock slug and the existing CareerPower CDN URL. The localhost paper import used the JSON metadata via `POST /api/admin/import-papers`, and the local replica returned the same URL. The SSC GD paper page reuses the Hodivo PDF viewer with the alternate CDN copy recorded in the manifest. It shows **Try this mock test** directly below the paper details, above the scrollable PDF with zoom controls. Mobile Chrome verified navigation from the paper page through answer save, resume, and review.

Start collecting at the [SSC answer-key archive](https://ssc.gov.in/home/answer-key). For each sitting, record the cycle, date, shift, language, paper or response-sheet reference, answer-key version, question IDs, marking scheme, and omissions in the source manifest. The [2025 SSC final-key notice](https://ssc.gov.in/api/attachment/uploads/masterData/AnswerKeys/Write_Up_English_26062025.pdf) documents the time-limited candidate download window. Keep reproduced answers pending official verification until the exact final key is available.

| Level | Status      | Next artifact                                                                                                                                                                                                                                                                                       |
| ----- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | In progress | Catalogue timing badge and replica-routing checks passed. The local baseline includes the imported SSC GD sitting. Browser expiry and retry passed on the one-minute fixture. Next, reconcile exact PDF matches for the other families and verify paper-specific timing before enabling timed mode. |
| 1–5   | Planned     | One scoped work item at a time after the preceding acceptance checks                                                                                                                                                                                                                                |

### Local GATE EE 2026 scoring pilot

The 24-question MCQ subset uses a versioned rule with the official question weights and third-mark deductions. Local primary and replica import succeeded. A signed-in API submission verified 1 correct, 2 incorrect, and 21 skipped for **1 / 34 marks**, with per-question awards of +2, −⅓, −⅔, and 0. This is a practice subset of the original sitting. Multi-select, numeric answers, and marks-to-all remain open.

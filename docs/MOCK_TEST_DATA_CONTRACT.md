# Hodivo Mock Test Data Contract

This document defines the canonical data contract for Hodivo's mock-test and previous-year question bank across fixtures, importers, PostgreSQL (`prisma/schema.prisma`), and the versioned rule registry (`src/lib/mock-test-rules.ts`).

All future exam research, extraction, and import batches must follow these rules.

---

## 1. Stable, Separate Identities

Never overload one identifier for multiple concepts:

| Identifier          | Purpose                                    | Existing SSC CGL Example         |
| ------------------- | ------------------------------------------ | -------------------------------- |
| `examKey`           | Exam family / catalogue key                | `ssc-cgl`                        |
| `sourcePaperId`     | Exact source paper or sitting              | `ssc-cgl-2024-t2-p1`             |
| `setSlug`           | Practice set / route slug                  | `2024-tier-2-paper-1`            |
| `questionId` (`id`) | Globally unique question record            | `ssc-cgl-2024-t2-p1-q3`          |
| `ruleVersionId`     | Versioned exam scheme in the rule registry | `ssc-cgl-tier-2-paper-1-2024-v1` |

- Keep `sourceQuestionNumber` (the original printed question number) separate from `questionId`.
- Preserve existing IDs (`ssc-cgl-2024-t2-p1`, `2024-tier-2-paper-1`, `ssc-cgl-2024-t2-p1-q3`, `ssc-cgl-tier-2-paper-1-2024-v1`).

---

## 2. Source Paper & Sitting Rules

- Give every distinct sitting, shift, or booklet its own `sourcePaperId` when its questions or official identity differ.
- Construct new `sourcePaperId` values from exam, cycle, tier, paper, and available sitting/shift or booklet information.
- If a shift is unknown, leave `shift` as `null` and assign a stable `sourcePaperId`. Never merge two papers merely because both have `shift: null`.
- Filling in a missing `sittingDate` or `shift` later must **not** rename `sourcePaperId` or `questionId` values already referenced by questions or attempts.

---

## 3. Question, Option, and Translation Rules

- Preserve `officialQuestionId` and official option IDs when available.
- For bilingual papers, use `officialQuestionId` or `translationGroupId` to link translated copies of the same question so a generated mock cannot count both as separate questions.
- Preserve original question order for exact previous-year paper sets.
- Section sets (`section-<sectionId>`) and topic sets (`topic-<sectionId>--<topicId>`) reference existing `questionId` records rather than duplicating questions.
- Optional diagram fields (`diagramUrl`, `diagramSvg`, `diagramAlt`) are supported on both questions and individual options:
  - `diagramUrl`: preferred for raster/PDF crops hosted on R2/HTTPS CDN (or root-relative `/...`). Blocked aggregator hosts, credentials, `javascript:`/`data:`, and protocol-relative URLs are rejected; `http://localhost` / `http://127.0.0.1` are allowed only outside production (`NODE_ENV !== 'production'`).
  - `diagramSvg`: optional sanitized inline SVG markup (capped at 32,768 bytes / 32 KB UTF-8 to avoid bloating PostgreSQL and `questionSnapshots`). Rendered exclusively via `<img src="data:image/svg+xml;charset=utf-8,...">`, never `dangerouslySetInnerHTML`. Prefer `diagramUrl` for PDF crops.
  - `diagramAlt`: optional accessible alt text. Diagram-only options may have empty `text` when `diagramUrl` or `diagramSvg` is provided.
  - Plain options without diagrams omit `diagramUrl`, `diagramSvg`, and `diagramAlt` keys instead of storing `null`/`undefined`.

---

## 4. Paper Origin vs. Answer Provenance

Track **paper origin** and **answer provenance** (`answerSource`) independently:

- An official paper can have a coaching-derived answer.
- A coaching mock can have a publisher-supplied answer.

Supported `AnswerSource` values in `src/lib/mock-tests.ts`:

- `official_final` — use **only** when the answer is matched to the official final answer key for that exact paper and question.
- `official_provisional` — use when matched only to an official provisional/tentative key.
- `derived` — use for coaching solutions, independently solved answers, or unverified keys.

Keep provider name, source URLs, and verification evidence in the import manifest or accompanying metadata.

---

## 5. `ExamPaper` Linking & Idempotent Imports

- Link `MockQuestion.examPaperId` to an existing `ExamPaper` record **only** after the paper's identity is verified.
- Keep `examCycleYear`, `sittingDate`, `language`, and `shift` as separate fields.
- Re-running an import must be idempotent: preserve an existing question's source attribution and answer verification status; send conflicts (changed prompt, options, or answer key) for manual review rather than silently overwriting.

---

## 6. Versioned Rule Registry & Attempt Binding

- Store shared timing, section quotas, and scaled-integer marking in `ExamRuleVersion` (`src/lib/mock-test-rules.ts` / `content/mock-tests/rules/`).
- One `ExamRuleVersion` may cover multiple sittings or cycles whose official scheme matches.
- A historical paper references its historical rule. A generated mock uses the rule selected at start.
- Importers match the exam, stage, paper type and covered cycle before binding a weighted rule. An explicit upload ID narrows that lookup. Older unweighted papers can still use the stage rule.
- GATE EE 2023–25 bind their own three-hour rules on re-import. The checked-in 2026 copy has derived answers and reversed numbering, so it keeps counts only. Practice validates the original aptitude (1–10) and EE (11–65) blocks because subject quotas overlap in question order.
- A curated weighted MCQ set can store a complete `questionWeights` map keyed by stable question ID in its rule version. The scorer multiplies the scaled correct, incorrect, and blank amounts by each question’s weight. Weighted rule versions are immutable and scoped to the matching exam, stage, paper type, and verified cycle.
- Persist `ruleVersionId` and the exact ordered `questionIds` snapshot on `MockTestAttempt` at start.

### Attempt identity and timing

- For virtual section and topic sets, `setId` references the base paper and `practiceSlug` stores the chosen URL slug. History, resume, results and retries use the saved slug. Null retains the linked paper identity for old rows and exact papers.
- Start and resume return sanitized question snapshots with section and topic labels. Resume returns `isRetry` from the prior attempt link. An untimed deadline alone does not identify a retry.
- An optional `durationSeconds` sets one overall deadline from the saved start time. Null uses the exam rule, including group locks. Practice stays count-only and may be timed. Retries start untimed. Saving stops at the deadline and overall submissions retain the existing five-second grace.
- The worker and ID-based backfill copy these columns and nullable `markedQuestionIds`. No marking endpoint is exposed yet.

### Practice setup API

| API                                            | Behaviour                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/mock-tests/:examKey/:setSlug/start` | No body: as before. Body `{ sections, count, time }` on a `section-*`, `topic-*` or `practice` slug: the server picks unseen questions first, then random. `count` is a whole number up to the pool or `all`; `time` is `none`, `pace` or 1 to 240 minutes. Client question ids are rejected. Invalid or empty selections and unavailable pace are a 400. |
| `POST /api/mock-tests/:examKey/mistakes/start` | Signed in. Body `{ mistakes: true, count }`. The server picks the student's open mistakes, longest-standing first, capped to how many there are, untimed. None open is a 400 and creates nothing.                                                                                                                                                         |
| `GET /api/mock-tests/:examKey/mistakes/count`  | Signed in, `private, no-store`, replica read. Returns `{ count }`: questions whose latest answered finished attempt was wrong and that are still in the exam's bank. Skips change nothing.                                                                                                                                                                |
| `GET /api/mock-tests/:examKey/:setSlug`        | Public setup summary with paper details, timing, `questionCount`, `sections` and `topicLabels`. The `practice` slug summarizes the whole exam. Question bodies arrive with the authenticated start or resume response.                                                                                                                                    |

- A session built from a body is saved with `practiceSlug` `practice` (a `topic-*` slug keeps its own) and no rule version, so it never gets exam marks or section locks. No real set may use the slug `practice` or `mistakes`; importers reject them. A mistakes session is saved with `practiceSlug` `mistakes`.
- Retry returns `title` with the retried count. Start and resume return `title`, `questionCount`, `durationSeconds` and `paceAvailable`.
- The setup form uses `paceSeconds` (seconds per question, or null) and section counts to show the time before starting. A section page also needs `GET /api/mock-tests/:examKey` so students can add other sections. A topic stays within its own pool.
- Exam pace is the newest verified rule's (database first, then the rule files when there is none or it has no `totalQuestions`) `overallDurationSeconds / totalQuestions`, times the question count, rounded once. Without a verified rule or `totalQuestions` it is unavailable. `totalQuestions` does not affect scoring, so it is ignored by the rule immutability check.

### Which rule applies (decided 2026-12-16)

- **One exam key per exam.** All cycles of an exam live under one `examKey` (e.g. `ssc-cgl`). Each question keeps its own cycle and `sourcePaperId`, so section and topic practice can mix years.
- **Untimed practice needs no rule.** It is count-only (correct / incorrect / skipped).
- **Generated mocks and marks use the latest verified rule** for that exam/tier/paper (today `ssc-cgl-tier-2-paper-1-2024-v1`). Older questions keep their source and answer key but earn marks under that rule.
- **Never apply the latest rule to an older cycle without checking the official notice.** `coveredCycles` lists only cycles verified to match. If SSC changes the scheme, add a new version (e.g. `...-2025-v2`) and leave earlier IDs untouched.
- **Different tier or paper type** (Tier I, Paper II) always gets its own rule.
- **Per-cycle historical rules** are only needed if exact historical papers are scored "as originally set". This is optional and not planned for V0.

---

## 7. Current Schema & Importer Status (Important for Researchers)

`importAllCuratedPapers` (`src/lib/mock-test-importer.ts`), `POST /api/admin/import-mock-tests`, and `scripts/import-mock-tests.ts --http` import curated question banks across multiple exams (`ssc-cgl`, `upsc-epfo`, `gate-ee`, `ssc-gd`, `rrb-ntpc-graduate`, etc.), commit `SyncOutbox(MOCK_TEST_SET)` atomically on Neon, sync via `src/worker/sync-worker.ts` to `SLAVE_DATABASE_URL` (`hodivo-slave-db`), and trigger ISR revalidation + IndexNow. Researchers must still account for these schema limits rather than emitting unsupported columns directly into DB imports:

1. **`MockQuestion` missing metadata columns:** `prisma/schema.prisma` currently stores `id`, `sourcePaperId`, `examPaperId`, `sourceQuestionNumber`, `section`, `topic`, `language`, `prompt`, `diagramUrl`, `diagramSvg`, `diagramAlt`, `options` (JSON items supporting optional `diagramUrl`, `diagramSvg`, `diagramAlt`), `correctOptionId`, `correctOptionIds`, `explanation`, `answerSource`, and `revision`. It does **not** yet have columns for `officialQuestionId`, `questionType`, `passageRef`, `diagramRef`, or `translationGroupId` (though these exist in `StoredQuestionRecord` in `src/lib/mock-tests.ts`).
2. **No `MockSourcePaper` table in Prisma:** `MockTestSet.paper` stores cycle year, stage, paper type, sitting date, shift and verification status. `questionPaperRef`, `answerKeyRef` and provider/manifest links are still only in the JSON fixtures.
3. **No `official_provisional` / coaching-provider distinction in DB:** `AnswerSource` supports `official_final`, `official_provisional`, and `derived`, but `MockQuestion` has no separate `paperOrigin` or `provider` column; keep those in the import manifest until added.
4. **Rule binding on import (`src/lib/mock-test-importer.ts`):** Only papers with `answerSource === 'official_final'` auto-bind an `ExamRuleVersion` unless configured otherwise; `official_provisional` / `derived` sets stay `isCountOnly: true` (`ruleVersionId: null`). A new exam or set needs no code change (see section 9). A supplied `rule` is stored even with a count-only paper, so practice can show marks. It must carry a complete scoring config, checked in `src/lib/mock-test-rule-store.ts` because stored rows cannot be replaced; concurrent first imports retry. The database importer also requires the rule to cover the exam cycle; `--http` does so only for weighted rules, so older SSC CGL sittings stay timed there. The two importers therefore still differ for those papers.

### UPSC Prelims exams (added 2026-12-30)

| `examKey`     | Rule                                  | Official scheme (question paper cover)       |
| ------------- | ------------------------------------- | -------------------------------------------- |
| `upsc-cse`    | `upsc-cse-prelims-gs1-2025-v1`        | GS Paper I: 100 questions, 200 marks, 2 h    |
| `upsc-ese-ee` | `upsc-ese-ee-prelims-paper-2-2026-v1` | Paper II (EE): 150 questions, 300 marks, 3 h |

- Both deduct one third for a wrong answer. Both use stage `prelims` and paper type `official-pyq`, matching the extracted papers. No paper content is in the repo, so neither exam shows publicly until a paper is imported.
- UPSC publishes no section split, so every `questionQuota` is 0 and no mock is generated. `totalQuestions` carries the official paper size.
- ESE Prelims is two papers. Only Paper II is set up, because only it has been extracted. Paper I needs its own paper type, rule and `setSlug`.
- `upload.ts` imports count-only by default and sends the matching checked-in rule with the paper; use `--mode rule-bound --rule-version-id` for a timed set.

### RRB NTPC Graduate CBT-2 (added 2026-12-30)

- `rrb-ntpc-graduate-cbt-2-2025-v1`: 120 questions (35 maths, 35 reasoning, 50 awareness), 90 minutes, +1 and −1/3. Source: [CEN 06/2025](https://www.rrbbnc.gov.in/notifications/Final%20CEN%2006_2025_21-10-2025_Publish.pdf), page 19, §13.2.1. CBT-1 (page 18, §13.1) was confirmed against the same notice.
- Stage is read from `-cbt1-` / `-cbt-2-` (any case) in `sourcePaperId`; an RRB paper without it gets no rule. The catalogue, set preview, start, saved attempts (timer, resume, submit) and grading use this one check. Every stage in a set needs its own verified rule, or the set gets counts only; a mixed set also needs both rules to mark alike.
- A rule binds (at import) only if it is `verified` and its `stageId` matches the paper. An already bound set whose rule does not cover it starts untimed and is marked by the stage's rule.
- Generated mocks stay unavailable unless section quotas fill the declared paper, so zero-quota rules never produce one.
- Deploying does not store a rule. `upload.ts` and `--http` send the checked-in rule of the paper's exam and stage, and the API stores it even for a count-only paper, so a CBT-2 rule installs without binding or timing anything.
- Still missing: pace is per exam, so CBT-2 practice uses the CBT-1 pace (54 s a question, not 45 s).

---

## 8. Caching & Revalidation Policy

- **Public catalogues (`/mock-tests` and `/mock-tests/[examKey]`):** Response data contains no user/session state and uses 6-hour ISR (`export const revalidate = 21600` + `next: { revalidate: 21600 }`). After `POST /api/admin/import-mock-tests` or `scripts/import-mock-tests.ts` commits a set change, `notifyMockTestsRevalidated()` triggers `POST /api/revalidate-jobs?scope=mock-tests[&examKey=...]`, which calls `revalidatePath('/mock-tests')` and `revalidatePath('/mock-tests/<examKey>')`.
- **Public setup:** Successful catalogue, exam and set GETs allow 60 seconds of HTTP caching. Metadata and the page share a [React cache lookup](../components/mock-tests/mock-test-data.ts) per render. Next revalidates the public set and setup section counts after 60 seconds. The [sync notification handler](../app/api/revalidate-jobs/route.ts) expires the exam's cache tag immediately because changing one paper also changes its section, topic and practice pools.
- **Question reads:** The exam and set summaries read only IDs, sections and topics. Practice filters the pool in PostgreSQL, passes IDs and sections to the existing unseen-first picker, then restores the picked order after reading those full rows. A timed paper keeps its published order and rule.
- **Private practice:** The page still checks the session per request. Keep the rendered page, session, history and attempt responses out of shared caches. Start and resume return the owner's sanitized question snapshot.
- **Attempt list (`GET /api/mock-tests/attempts`):** With `?examKey=&setSlug=` (both slugs, else 400) it returns only that set's unfinished, non-retry attempts and no progress. The signed-in set page uses it to offer Resume, then `GET .../attempt` for the time left.
- **Attempt type (`typeLabel` in the same list):** `Full paper`, `Section: <names>`, `Retry` or `Mistakes`, worked out from the saved attempt for the history card. No new column.
- See [the shared deployment & caching guide](VERCEL_AND_TUNNEL_DEPLOYMENT.md#7-caching-rules-route-inventory--skeleton-sizing) for the full route table, Cloudflare scoping rules, and first-viewport skeleton guidelines.

---

## 9. Exam and paper details in the database

`MockTestExam` (one row per `examKey`) and `MockTestSet.paper` are the master copy. A missing row or empty `paper` falls back to `src/lib/mock-test-store/metadata.ts`.

| API                                  | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/admin/import-mock-tests`  | Requires `exam.groupId`, `groupLabel`, `examName` (`examFullName` optional) and `sourcePaper.examCycleYear`, `stageLabel`, `paperTypeLabel`, `sittingDate` (`YYYY-MM-DD` or null), `shift` (text or null), `verificationStatus`. Bad values are a 400 and save nothing. Saves `paper` with the set. Creates a missing exam row and never changes an existing one: an exam listed in `metadata.ts` is copied from there, any other starts `pending`. |
| `GET /api/admin/mock-exams/:examKey` | Ingest token. The stored row and its `version`, from the primary. 404 when there is no row.                                                                                                                                                                                                                                                                                                                                                         |
| `PUT /api/admin/mock-exams/:examKey` | Ingest token. Body: `groupId`, `groupLabel`, `examName`, `examFullName`, `stageLabel`, `paperTypeLabel`, `verificationStatus`, `blockSubjects` (`{ block, subjects[] }` or null) and `version`. Replaces the whole row. A stale or missing `version` on an existing row is a 409. Queues a `MOCK_TEST_SET` sync for one of the exam's sets.                                                                                                         |

- The sync worker and backfill copy the exam row together with each set. The import route creates the row on the primary only; the replica's direct import never makes its own copy.
- `blockSubjects` overrides the subject list in `mock-practice-marks.ts`, used when a rule names only a broad block.
- **Rollout:** apply migration `20261230120000_add_mock_test_exam` to slave-db, then Neon, before the new API and worker run. It only adds a table and a column, so the previous images still work after a rollback.
- **Still missing:** attempt titles and history cards take the exam name from `metadata.ts`, not the row. Sets imported before this change have no `paper` until re-imported. No delete API for exam rows.

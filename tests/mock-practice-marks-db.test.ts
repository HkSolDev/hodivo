import assert from 'node:assert/strict';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts';
import {
  importCuratedPaperPayload,
  loadVerifiedRulesFromDisk,
  type CuratedPaperQuestion,
} from '../src/lib/mock-test-importer';
import { MISTAKES_SLUG, PRACTICE_SLUG } from '../src/lib/mock-practice';
import type { ExamRuleVersion } from '../src/lib/mock-test-rules';
import type { MockTestAnswer } from '../src/lib/mock-tests';

const skip = !process.env.DATABASE_URL && 'DATABASE_URL is required.';

/** One question per rule slot, numbered in the official section blocks. */
function fullPaper(rule: ExamRuleVersion, sourcePaperId: string) {
  const sectionIds = rule.sections.flatMap((s) =>
    Array<string>(s.questionQuota).fill(s.sectionId),
  );
  // UPSC fixes only one quota; the rest of the paper is spread over the others.
  const open = rule.sections.filter((s) => !s.questionQuota);
  for (let i = 0; sectionIds.length < rule.totalQuestions!; i += 1)
    sectionIds.push(open[i % open.length]!.sectionId);
  const hasTypedPenalties = rule.natIncorrectPenaltyScaled !== undefined;
  const right: Record<string, MockTestAnswer> = {};
  const questions = sectionIds.map((sectionId, i): CuratedPaperQuestion => {
    const id = `${sourcePaperId}-q${i + 1}`;
    const base = {
      id,
      sourcePaperId,
      sourceQuestionNumber: i + 1,
      sectionId,
      topicId: 'topic',
      language: 'en',
      prompt: 'Pick.',
      options: ['a', 'b', 'c'].map((key) => ({ id: key, text: key })),
      answerSource: 'official_final',
      explanation: 'b.',
    };
    if (hasTypedPenalties && i === 1) {
      right[id] = '1';
      return {
        ...base,
        questionType: 'nat',
        options: [],
        natMin: 1,
        natMax: 1,
      };
    }
    if (hasTypedPenalties && i === 2) {
      right[id] = ['a', 'b'];
      return {
        ...base,
        questionType: 'multi-select',
        correctOptionIds: ['a', 'b'],
      };
    }
    right[id] = 'b';
    return { ...base, correctOptionId: 'b' };
  });
  return { questions, right, wrongId: questions[0]!.id };
}

// Questions are read back from real columns, so a fake database would not
// catch a wrong column name.
for (const file of loadVerifiedRulesFromDisk()) {
  const rule = file as unknown as ExamRuleVersion;
  test(
    `${rule.id}: submit, retry, history and mistakes`,
    { skip },
    async () => {
      const db = new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
      });
      const sourcePaperId = `${rule.id}-dbtest`;
      // Its own exam, so practice never picks up questions other tests left.
      const examKey = sourcePaperId;
      const ruleId = `${sourcePaperId}-rule`;
      const owner = `${sourcePaperId}-owner`;
      const setSlugs = [`${sourcePaperId}-full`, `${sourcePaperId}-unbound`];
      const [fullSlug, unboundSlug] = setSlugs as [string, string];
      const { questions, right, wrongId } = fullPaper(rule, sourcePaperId);
      const questionIds = questions.map((q) => q.id);
      const total = questionIds.length;
      let clockOffset = 0;
      const store = createMockTestDbAttemptStore(db, {
        now: () => Date.now() + clockOffset,
      });
      const mine = { ownerToken: owner, examKey };
      const answers = { ...right, [wrongId]: 'a' };

      /** Submits; a timed paper is answered group by group as each opens. */
      async function submit(
        attemptId: string,
        setSlug: string,
        key: Record<string, MockTestAnswer>,
      ) {
        const attempt = await store.resumeAttempt({ ...mine, attemptId });
        assert.ok(attempt);
        const given = Object.fromEntries(
          attempt.questionIds.map((id) => [id, key[id]!]),
        );
        for (const group of attempt.groupWindows) {
          clockOffset = group.opensAtMs - Date.now() + 1000;
          for (const q of attempt.questions) {
            if (!group.sectionIds.includes(q.sectionId)) continue;
            await store.saveAnswer({
              ...mine,
              attemptId,
              questionId: q.id,
              optionId: given[q.id]!,
            });
          }
        }
        const result = await store.submitAttempt({
          ...mine,
          setSlug,
          attemptId,
          answers: attempt.groupWindows.length ? {} : given,
        });
        clockOffset = 0;
        assert.ok(result);
        return result;
      }

      async function run(
        setSlug: string,
        setup?: Parameters<typeof store.startAttempt>[0]['setup'],
      ) {
        const started = await store.startAttempt({ ...mine, setSlug, setup });
        assert.ok(started);
        const result = await submit(started.attemptId, setSlug, answers);
        return { attemptId: started.attemptId, result };
      }

      try {
        const paper = {
          exam: {
            groupId: examKey,
            groupLabel: examKey,
            examKey,
            examName: examKey,
          },
          sourcePaper: {
            sourcePaperId,
            setSlug: fullSlug,
            title: sourcePaperId,
            examCycleYear: (rule.coveredCycles as number[])[0]!,
            stageId: rule.stageId,
            stageLabel: rule.stageId,
            paperTypeId: rule.paperTypeId,
            paperTypeLabel: rule.paperTypeId,
            sittingDate: null,
            shift: null,
            verificationStatus: 'verified' as const,
          },
          questionIds,
          questions,
        };
        await importCuratedPaperPayload(db, {
          mode: 'rule-bound',
          rule: { ...file, id: ruleId, examKey },
          paper,
        });
        await importCuratedPaperPayload(db, {
          mode: 'count-only',
          paper: {
            ...paper,
            sourcePaper: { ...paper.sourcePaper, setSlug: unboundSlug },
          },
        });

        const sections = [...new Set(questions.map((q) => q.sectionId))];
        const practice = await run(PRACTICE_SLUG, {
          sections,
          count: 'all',
          time: 'none',
        });
        const unbound = await run(unboundSlug);
        const full = await run(fullSlug);
        for (const { result } of [practice, unbound, full]) {
          assert.deepEqual(result.counts, {
            correct: total - 1,
            incorrect: 1,
            skipped: 0,
          });
          assert.ok(Number(result.overallMarksScaled) > 0);
          assert.equal(
            result.overallMarksScaled,
            full.result.overallMarksScaled,
          );
        }
        assert.equal(practice.result.marksBasis, 'practice');
        assert.equal(unbound.result.marksBasis, 'practice');
        assert.equal(full.result.marksBasis, undefined);
        assert.equal(await store.countMistakes(examKey, owner), 1);

        const retry = await store.startRetryFromAttempt({
          ...mine,
          setSlug: fullSlug,
          priorAttemptId: full.attemptId,
        });
        assert.deepEqual(retry?.questionIds, [wrongId]);
        const retried = await submit(retry!.attemptId, fullSlug, answers);
        assert.equal(retried.counts.incorrect, 1);
        assert.equal(retried.marksBasis, 'practice');

        const revision = await store.startAttempt({
          ...mine,
          setSlug: MISTAKES_SLUG,
          setup: { mistakes: true, count: 'all' },
        });
        assert.deepEqual(revision?.questionIds, [wrongId]);
        const revised = await submit(revision!.attemptId, MISTAKES_SLUG, right);
        assert.equal(revised.counts.correct, 1);
        assert.equal(await store.countMistakes(examKey, owner), 0);

        const history = await store.listAttempts(owner);
        assert.equal(history.length, 5);
        assert.ok(history.every((a) => a.score && a.set.title));
        const progress = await store.getProgress(owner);
        assert.ok(progress.find((p) => p.examKey === examKey)?.sections.length);
        const saved = await store.resumeAttempt({
          ...mine,
          attemptId: full.attemptId,
        });
        assert.equal(saved?.result?.counts.incorrect, 1);
      } finally {
        await db.mockTestAttempt.deleteMany({ where: { ownerToken: owner } });
        await db.mockTestSet.deleteMany({
          where: { setSlug: { in: setSlugs } },
        });
        await db.mockQuestion.deleteMany({ where: { sourcePaperId } });
        await db.examRuleVersion.deleteMany({ where: { id: ruleId } });
        await db.$disconnect();
      }
    },
  );
}

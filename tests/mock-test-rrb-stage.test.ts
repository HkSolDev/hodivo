import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import {
  importCuratedPaperPayload,
  loadVerifiedRulesFromDisk,
  MockTestImportValidationError,
  ruleForPaper,
  type CuratedPaperImportPayload,
} from '../src/lib/mock-test-importer.js';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts.js';
import { practiceMarks } from '../src/lib/mock-practice-marks.js';
import {
  attemptTiming,
  coveringRule,
  latestPaceSeconds,
} from '../src/lib/mock-test-store/rules.js';
import { defaultMockTestRuleRegistry } from '../src/lib/mock-test-rules.js';
import type { StoredQuestionRecord } from '../src/lib/mock-tests.js';

const cbt1 = defaultMockTestRuleRegistry.getById(
  'rrb-ntpc-graduate-cbt-1-2025-v1',
)!;
const cbt2 = defaultMockTestRuleRegistry.getById(
  'rrb-ntpc-graduate-cbt-2-2025-v1',
)!;
const rows = (...rules: unknown[]) => rules.map((config) => ({ config }));

function question(stage: string): StoredQuestionRecord {
  return {
    id: `rrb-ntpc-grad-cen-06-2025-${stage}-s1-q1`,
    sourcePaperId: `rrb-ntpc-grad-cen-06-2025-${stage}-2026-07-10-s1`,
    sectionId: 'mathematics',
    topicId: null,
    language: 'en',
    prompt: 'Prompt',
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    correctOptionId: 'a',
    answerSource: 'derived',
    explanation: null,
  };
}

const ruleFor = (questions: StoredQuestionRecord[], ...rules: unknown[]) =>
  practiceMarks(questions, {}, rows(...rules))?.ruleVersionId ?? null;

test('each RRB stage is marked by its own rule, in either row order', () => {
  for (const order of [
    [cbt1, cbt2],
    [cbt2, cbt1],
  ]) {
    assert.equal(ruleFor([question('cbt2')], ...order), cbt2.id);
    assert.equal(ruleFor([question('cbt1')], ...order), cbt1.id);
  }
});

test('marks need a verified rule for every stage in the set', () => {
  const pending = { ...cbt2, verificationStatus: 'pending' };
  const hyphenated = {
    ...question('cbt2'),
    sourcePaperId: 'rrb-ntpc-graduate-cbt-2-s1',
  };
  for (const rules of [[cbt1], [cbt1, pending]]) {
    assert.equal(ruleFor([question('cbt2')], ...rules), null);
    assert.equal(ruleFor([hyphenated], ...rules), null);
    assert.equal(ruleFor([question('cbt1'), question('cbt2')], ...rules), null);
  }
  assert.equal(ruleFor([hyphenated], cbt1, cbt2), cbt2.id);
  // Both stages verified with the same marking: a mixed set is marked.
  assert.ok(ruleFor([question('cbt1'), question('cbt2')], cbt1, cbt2));
  const harsher = { ...cbt2, incorrectPenaltyScaled: 2 };
  assert.equal(
    ruleFor([question('cbt1'), question('cbt2')], cbt1, harsher),
    null,
  );
});

test('an RRB question of unknown stage gets no rule', () => {
  const unknown = { ...question('cbt2'), sourcePaperId: 'rrb-ntpc-shift1' };
  const upper = {
    ...question('cbt2'),
    sourcePaperId: 'rrb-ntpc-graduate-2025-CBT2-shift1',
  };
  assert.equal(ruleFor([unknown], cbt1, cbt2), null);
  assert.equal(ruleFor([question('cbt1'), unknown], cbt1, cbt2), null);
  assert.equal(ruleFor([upper], cbt1), null);
  assert.equal(ruleFor([upper], cbt1, cbt2), cbt2.id);
  assert.equal(coveringRule({ config: cbt1 }, [unknown]), null);
});

test('a saved attempt of unknown stage is untimed despite its CBT-1 binding', () => {
  const timing = (sourcePaperId: string) =>
    attemptTiming({
      ruleVersion: { config: cbt1 },
      priorAttemptId: null,
      createdAt: new Date(0),
      durationSeconds: null,
      questionSnapshots: [{ ...question('cbt1'), sourcePaperId }],
    });
  const unknown = timing('rrb-ntpc-shift1');
  assert.equal(unknown.rule, null);
  assert.equal(unknown.deadlineAtMs, null);
  assert.equal(unknown.overallDurationSeconds, null);
  assert.equal(timing(question('cbt1').sourcePaperId).deadlineAtMs, 5_400_000);
});

test('each paper is sent the rule of its own stage', () => {
  const rules = loadVerifiedRulesFromDisk();
  for (const stageId of ['cbt-1', 'cbt-2']) {
    const paper = {
      exam: { examKey: 'rrb-ntpc-graduate' },
      sourcePaper: { stageId },
    };
    assert.equal(ruleForPaper(rules, paper as never)?.stageId, stageId);
  }
});

test('pace picks the earlier stage deterministically when cycles tie', async () => {
  for (const order of [
    [cbt1, cbt2],
    [cbt2, cbt1],
  ]) {
    const db = {
      examRuleVersion: {
        findMany: async () => order.map((config) => ({ config })),
      },
    } as never;
    assert.equal(await latestPaceSeconds(db, 'rrb-ntpc-graduate'), 54);
  }
});

test('CBT-2 practice shows marks with an exact one-third deduction', () => {
  assert.equal(cbt2.verificationStatus, 'verified');
  const first = question('cbt2');
  const second = { ...first, id: `${first.id}-2` };
  const marks = practiceMarks(
    [first, second],
    { [first.id]: 'a', [second.id]: 'b' },
    rows(cbt2),
  );
  assert.ok(marks);
  assert.equal(marks.marksBasis, 'practice');
  // In thirds of a mark: +3 for the right answer, -1 for the wrong one.
  assert.equal(marks.markingScale, 3);
  assert.equal(marks.overallMarksScaled, 2);
});

test(
  'CBT-2 import, mixed submit, retry and a wrong binding in PostgreSQL',
  { skip: !process.env.DATABASE_URL },
  async (t) => {
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });
    t.after(() => db.$disconnect());
    const examKey = 'rrb-stage-dbtest';
    const store = createMockTestDbAttemptStore(db);
    const mine = { ownerToken: `${examKey}-owner`, examKey };
    const copy = (rule: typeof cbt1) => ({
      ...rule,
      id: `${examKey}-${rule.stageId}`,
      examKey,
    });
    const paper = (stage: 'cbt1' | 'cbt2', ids: string[] = []) => {
      const own = {
        ...question(stage),
        id: `${examKey}-${stage}`,
        sourcePaperId: `${examKey}-${stage}-s1`,
        sourceQuestionNumber: 1,
        topicId: 'average',
        explanation: 'Because.',
      };
      return {
        exam: { groupId: 'rrb', groupLabel: 'RRB', examKey, examName: 'RRB' },
        sourcePaper: {
          sourcePaperId: own.sourcePaperId,
          setSlug: ids.length ? 'mixed' : stage,
          title: stage,
          examCycleYear: 2025,
          stageId: stage === 'cbt1' ? 'cbt-1' : 'cbt-2',
          stageLabel: stage,
          paperTypeId: stage,
          paperTypeLabel: stage,
          sittingDate: null,
          shift: null,
          verificationStatus: 'pending',
        },
        questionIds: [own.id, ...ids],
        questions: [own],
      } as unknown as CuratedPaperImportPayload['paper'];
    };
    async function submit(setSlug: string, attemptId: string) {
      const attempt = await store.resumeAttempt({ ...mine, attemptId });
      return store.submitAttempt({
        ...mine,
        setSlug,
        attemptId,
        answers: Object.fromEntries(
          attempt!.questionIds.map((id) => [id, 'b']),
        ),
      });
    }

    // A CBT-2 paper can bind to neither the CBT-1 rule nor a pending one.
    for (const rule of [
      copy(cbt1),
      {
        ...copy(cbt2),
        id: `${examKey}-pending`,
        verificationStatus: 'pending',
      },
    ]) {
      await assert.rejects(
        importCuratedPaperPayload(db, {
          paper: paper('cbt2'),
          mode: 'rule-bound',
          rule: rule as never,
        }),
        MockTestImportValidationError,
      );
    }
    for (const rule of [copy(cbt1), copy(cbt2)]) {
      await importCuratedPaperPayload(db, {
        paper: paper(rule.stageId === 'cbt-1' ? 'cbt1' : 'cbt2'),
        mode: 'rule-bound',
        rule: rule as never,
      });
    }
    await importCuratedPaperPayload(db, {
      paper: paper('cbt2', [`${examKey}-cbt1`]),
      mode: 'count-only',
    });

    const mixed = await store.startAttempt({ ...mine, setSlug: 'mixed' });
    const mixedResult = await submit('mixed', mixed!.attemptId);
    assert.equal(mixedResult!.overallMarksScaled, -2);

    // An older row that bound the CBT-2 set to the CBT-1 rule is not timed
    // and is marked by the CBT-2 rule, on the first try and on the retry.
    await db.mockTestSet.update({
      where: { id: `${examKey}:cbt2` },
      data: { ruleVersionId: copy(cbt1).id },
    });
    const page = await store.getExamPage(examKey);
    assert.equal(
      page!.sourcePapers.find((s) => s.setSlug === 'cbt2')!.isTimed,
      false,
    );
    const preview = await store.getSetForClient(examKey, 'cbt2');
    assert.equal(preview!.isTimed, false);
    assert.equal(preview!.overallDurationSeconds, null);
    assert.equal(preview!.ruleLabel, null);
    await db.mockTestSet.deleteMany({
      where: { examKey, setSlug: { not: 'cbt2' } },
    });
    const listed = await store.getCatalogue();
    assert.equal(listed.find((e) => e.examKey === examKey)!.isTimed, false);

    const first = await store.startAttempt({ ...mine, setSlug: 'cbt2' });
    assert.equal(first!.ruleLabel, null);
    const result = await submit('cbt2', first!.attemptId);
    assert.equal(result!.ruleVersionId, copy(cbt2).id);
    const retry = await store.startRetryFromAttempt({
      ...mine,
      setSlug: 'cbt2',
      priorAttemptId: first!.attemptId,
    });
    const retried = await submit('cbt2', retry!.attemptId);
    assert.equal(retried!.ruleVersionId, copy(cbt2).id);
    assert.equal(retried!.overallMarksScaled, -1);
  },
);

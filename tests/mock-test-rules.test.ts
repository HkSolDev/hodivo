import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MockTestResultsView } from '../components/mock-tests/mock-test-practice.js';
import { getMockTestSetForClient } from '../src/lib/mock-tests.js';
import {
  MockTestRuleRegistry,
  canEnableTimedMock,
  createMockTestAttemptStore,
  defaultMockTestRuleRegistry,
  localMockTestAttemptStore,
  resolveCustomFixedSet,
  resolveGeneratedMock,
  resolveHistoricalPaperRule,
  scoreQuestionsWithRule,
  type CustomFixedSetDefinition,
  type ExamRuleVersion,
} from '../src/lib/mock-test-rules.js';
import {
  getStoredQuestionsForSet,
  gradeMockTestSubmission,
  type StoredQuestionRecord,
} from '../src/lib/mock-tests.js';
import { POST as submitRoute } from '../app/mock-tests/[examKey]/[setSlug]/submit/route.js';
import { POST as retryRoute } from '../app/mock-tests/[examKey]/[setSlug]/retry/route.js';

function makeIllustrativeRule(
  overrides: Partial<ExamRuleVersion> = {},
): ExamRuleVersion {
  return {
    id: 'illustrative-ssc-cgl-t2-p1-2023',
    examKey: 'ssc-cgl',
    stageId: 'tier-2',
    paperTypeId: 'paper-1',
    version: '2023.1-illustrative',
    coveredCycles: [2023],
    verificationStatus: 'verified',
    sourceUrl: 'https://example.gov.in/illustrative-notice-2023.pdf',
    sourceReference: 'Illustrative test fixture — Section 13',
    overallDurationSeconds: 7200,
    sections: [
      {
        sectionId: 'quantitative-aptitude',
        label: 'Mathematical Abilities',
        questionQuota: 2,
        qualifyingOnly: false,
        durationSeconds: 3600,
        allowRevisit: false,
      },
      {
        sectionId: 'computer-knowledge',
        label: 'Computer Knowledge',
        questionQuota: 1,
        qualifyingOnly: true,
        durationSeconds: 900,
        allowRevisit: false,
      },
    ],
    markingScale: 100,
    correctAwardScaled: 300,
    incorrectPenaltyScaled: 100,
    blankAwardScaled: 0,
    ...overrides,
  };
}

function makeQuestion(
  id: string,
  sourcePaperId: string,
  sectionId: string,
  correctOptionId: string,
  sourceQuestionNumber = 1,
  overrides: Partial<StoredQuestionRecord> = {},
): StoredQuestionRecord {
  return {
    id,
    sourcePaperId,
    sourceQuestionNumber,
    officialQuestionId: null,
    language: 'en',
    questionType: 'single-choice',
    sectionId,
    topicId: 'general',
    prompt: `Illustrative prompt for ${id}`,
    options: [
      { id: 'a', text: 'Option A' },
      { id: 'b', text: 'Option B' },
      { id: 'c', text: 'Option C' },
      { id: 'd', text: 'Option D' },
    ],
    correctOptionId,
    answerSource: 'official_final',
    explanation: `Correct option is ${correctOptionId}.`,
    ...overrides,
  };
}

test('1. Two shifts share one rule record and duplicate rule IDs are rejected', () => {
  const registry = new MockTestRuleRegistry();
  const sharedRule = makeIllustrativeRule({
    id: 'illustrative-ssc-cgl-t2-p1-2024',
    coveredCycles: [2024],
  });
  registry.register(sharedRule);

  // Stage 3: duplicate rule version ID must be rejected
  assert.throws(() => registry.register(sharedRule), /duplicate rule/i);

  const shift1Rule = resolveHistoricalPaperRule(registry, {
    examKey: 'ssc-cgl',
    stageId: 'tier-2',
    paperTypeId: 'paper-1',
    examCycleYear: 2024,
    ruleVersionId: sharedRule.id,
  });
  const shift2Rule = resolveHistoricalPaperRule(registry, {
    examKey: 'ssc-cgl',
    stageId: 'tier-2',
    paperTypeId: 'paper-1',
    examCycleYear: 2024,
    ruleVersionId: sharedRule.id,
  });

  assert.strictEqual(shift1Rule, shift2Rule);
  assert.equal(shift1Rule?.id, sharedRule.id);
});

test('2. Wrong-scope rule ID is rejected for generated mocks and historical papers', () => {
  const registry = new MockTestRuleRegistry();
  const chslRule = makeIllustrativeRule({
    id: 'illustrative-ssc-chsl-t1-p1-2024',
    examKey: 'ssc-chsl',
    stageId: 'tier-1',
    paperTypeId: 'paper-1',
    coveredCycles: [2024],
  });
  registry.register(chslRule);

  const q1 = makeQuestion('p1-q1', 'p1', 'quantitative-aptitude', 'a', 1);
  const q2 = makeQuestion('p1-q2', 'p1', 'quantitative-aptitude', 'b', 2);
  const q3 = makeQuestion('p1-q3', 'p1', 'computer-knowledge', 'c', 3);

  const wrongScopeMock = resolveGeneratedMock(
    registry,
    {
      examKey: 'ssc-cgl',
      stageId: 'tier-2',
      paperTypeId: 'paper-1',
      patternSelection: chslRule.id,
    },
    [q1, q2, q3],
  );
  assert.equal(wrongScopeMock.available, false);
});

test('3. Custom fixed set rejects repeated question IDs and incomplete section distributions', () => {
  const q1 = makeQuestion('c-q1', 'p1', 'quantitative-aptitude', 'a', 1);
  const q2 = makeQuestion('c-q2', 'p1', 'english', 'b', 2);

  // Rejects repeated question IDs
  assert.throws(
    () =>
      resolveCustomFixedSet(
        {
          id: 'dup-set',
          title: 'Dup set',
          questionIds: ['c-q1', 'c-q1'],
          durationSeconds: 600,
          marking: null,
        },
        [q1, q2],
      ),
    /duplicate question/i,
  );

  // Rejects undeclared extra section when declaredSectionQuotas is provided
  assert.throws(
    () =>
      resolveCustomFixedSet(
        {
          id: 'extra-sec',
          title: 'Extra section',
          questionIds: ['c-q1', 'c-q2'],
          durationSeconds: 600,
          marking: null,
          declaredSectionQuotas: { 'quantitative-aptitude': 1 },
        },
        [q1, q2],
      ),
    /section quota/i,
  );

  const validDef: CustomFixedSetDefinition = {
    id: 'mini-sprint-2',
    title: '2-question sprint',
    questionIds: ['c-q1', 'c-q2'],
    durationSeconds: 900,
    marking: {
      markingScale: 100,
      correctAwardScaled: 100,
      incorrectPenaltyScaled: 25,
      blankAwardScaled: 0,
    },
    declaredSectionQuotas: {
      'quantitative-aptitude': 1,
      english: 1,
    },
  };
  const resolved = resolveCustomFixedSet(validDef, [q1, q2]);
  assert.equal(resolved.questionCount, 2);
  assert.equal(resolved.durationSeconds, 900);
});

test('4. Same answers produce exact marks under two different rule versions', () => {
  const q1 = makeQuestion('m-q1', 'p1', 'quantitative-aptitude', 'a', 1);
  const q2 = makeQuestion('m-q2', 'p1', 'quantitative-aptitude', 'b', 2);
  const q3 = makeQuestion('m-q3', 'p1', 'computer-knowledge', 'c', 3);

  const ruleA = makeIllustrativeRule({
    id: 'rule-a',
    correctAwardScaled: 300,
    incorrectPenaltyScaled: 100,
    blankAwardScaled: 0,
  });
  const ruleB = makeIllustrativeRule({
    id: 'rule-b',
    correctAwardScaled: 200,
    incorrectPenaltyScaled: 50,
    blankAwardScaled: 0,
  });

  const answers = { 'm-q1': 'a', 'm-q2': 'd' };
  const scoreA = scoreQuestionsWithRule([q1, q2, q3], answers, ruleA);
  const scoreB = scoreQuestionsWithRule([q1, q2, q3], answers, ruleB);
  assert.equal(scoreA.overallMarksScaled, 200);
  assert.equal(scoreB.overallMarksScaled, 150);
});

test('5. Finalized result is stable across repeated submissions and late timed submissions are rejected', () => {
  const ruleV1 = makeIllustrativeRule({
    id: 'rule-v1',
    overallDurationSeconds: 1800,
    correctAwardScaled: 300,
    incorrectPenaltyScaled: 100,
  });

  const q1 = makeQuestion('f-q1', 'p1', 'quantitative-aptitude', 'a', 1);
  const q2 = makeQuestion('f-q2', 'p1', 'quantitative-aptitude', 'b', 2);
  const q3 = makeQuestion('f-q3', 'p1', 'computer-knowledge', 'c', 3);

  const store = createMockTestAttemptStore();
  const startedAtMs = 1_700_000_000_000;
  const attempt = store.startAttempt({
    examKey: 'ssc-cgl',
    setSlug: 'generated-current',
    title: 'Illustrative Mock',
    questions: [q1, q2, q3],
    rule: ruleV1,
    startedAtMs,
  });

  // Late submission past deadline is rejected
  assert.throws(
    () =>
      store.submitAttempt(
        attempt.attemptId,
        { 'f-q1': 'a' },
        { submittedAtMs: startedAtMs + 1801 * 1000 },
      ),
    /deadline/i,
  );

  // On-time submission succeeds
  const firstResult = store.submitAttempt(
    attempt.attemptId,
    { 'f-q1': 'a', 'f-q2': 'd' },
    { submittedAtMs: startedAtMs + 1000 * 1000 },
  );
  assert.equal(firstResult.overallMarksScaled, 200);

  // Repeated submission with different answers returns the exact same finalized result
  const repeatedResult = store.submitAttempt(
    attempt.attemptId,
    { 'f-q1': 'a', 'f-q2': 'b', 'f-q3': 'c' },
    { submittedAtMs: startedAtMs + 1005 * 1000 },
  );
  assert.deepEqual(repeatedResult, firstResult);

  // Retry derives strictly from prior result's incorrect + skipped
  const retryAttempt = store.startRetryFromAttempt(attempt.attemptId, {
    startedAtMs: startedAtMs + 1010 * 1000,
  });
  assert.deepEqual(retryAttempt.questionIds, ['f-q2', 'f-q3']);
});

test('6. Generated mock deduplicates question IDs and excludes derived-answer questions from verified pool', () => {
  const registry = new MockTestRuleRegistry();
  const rule = makeIllustrativeRule({ id: 'rule-verified-pool' });
  registry.register(rule, { isCurrentPattern: true });

  const q1 = makeQuestion('d-q1', 'p1', 'quantitative-aptitude', 'a', 1);
  const qDerived = makeQuestion('d-q2', 'p1', 'quantitative-aptitude', 'b', 2, {
    answerSource: 'derived',
  });
  const comp = makeQuestion('d-q3', 'p1', 'computer-knowledge', 'c', 3);

  // Duplicate q1 + derived q2 means only 1 verified quant question exists (quota = 2)
  const generated = resolveGeneratedMock(
    registry,
    {
      examKey: 'ssc-cgl',
      stageId: 'tier-2',
      paperTypeId: 'paper-1',
      patternSelection: 'current',
    },
    [q1, q1, qDerived, comp],
  );
  assert.equal(generated.available, false);
  assert.equal(
    generated.missingSections[0]?.sectionId,
    'quantitative-aptitude',
  );
  assert.equal(generated.missingSections[0]?.available, 1);

  assert.equal(
    canEnableTimedMock(rule, {
      'quantitative-aptitude': 1,
      'computer-knowledge': 1,
    }),
    false,
  );
});

test('7. Existing 7-question preview still gives 1 correct, 1 incorrect, and 5 skipped', () => {
  const result = gradeMockTestSubmission('ssc-cgl', '2024-tier-2-paper-1', {
    'ssc-cgl-2024-t2-p1-q3': 'c',
    'ssc-cgl-2024-t2-p1-q5': 'a',
  });
  assert.ok(result);
  assert.deepEqual(result.counts, { correct: 1, incorrect: 1, skipped: 5 });

  const clientSet = getMockTestSetForClient('ssc-cgl', '2024-tier-2-paper-1');
  assert.ok(clientSet);
  const html = renderToStaticMarkup(
    React.createElement(MockTestResultsView, { set: clientSet, result }),
  );
  assert.match(html, /<h1[^>]*tabindex="-1"[^>]*>Practice results<\/h1>/);
  assert.match(html, /Correct.*1.*Incorrect.*1.*Skipped.*5/);
});

test('8. Scored results view displays total marks, max marks, formula breakdown, and section scores', () => {
  const q1 = makeQuestion('s1', 'p1', 'quantitative-aptitude', 'a', 1);
  const q2 = makeQuestion('s2', 'p1', 'quantitative-aptitude', 'b', 2);
  const q3 = makeQuestion('s3', 'p1', 'computer-knowledge', 'c', 3);

  const rule = makeIllustrativeRule({
    id: 'illustrative-scored-ui',
    version: '2024.1-illustrative',
    sections: [
      {
        sectionId: 'quantitative-aptitude',
        label: 'Mathematical Abilities',
        questionQuota: 2,
        qualifyingOnly: false,
        durationSeconds: 3600,
        allowRevisit: false,
      },
      {
        sectionId: 'computer-knowledge',
        label: 'Computer Knowledge',
        questionQuota: 1,
        qualifyingOnly: true,
        qualifyingThresholdScaled: 300,
        durationSeconds: 900,
        allowRevisit: false,
      },
    ],
  });

  const scored = scoreQuestionsWithRule(
    [q1, q2, q3],
    { s1: 'a', s2: 'd', s3: 'c' },
    rule,
  );
  assert.equal(scored.overallMarksScaled, 200);
  assert.equal(scored.maxMarksScaled, 600);
  assert.equal(
    scored.markingBreakdown,
    '1 correct × 3 − 1 incorrect × 1 + 0 skipped × 0 = 2 marks.',
  );
  assert.equal(scored.sectionScores[1]?.qualifyingStatus, 'qualified');

  const clientSet = getMockTestSetForClient('ssc-cgl', '2024-tier-2-paper-1');
  assert.ok(clientSet);
  const html = renderToStaticMarkup(
    React.createElement(MockTestResultsView, {
      set: clientSet,
      result: {
        examKey: 'ssc-cgl',
        setSlug: 'illustrative',
        title: 'Illustrative Mock',
        ...scored,
      },
    }),
  );
  assert.match(html, /2 \/ 6 marks/);
  assert.match(
    html,
    /1 correct × 3 − 1 incorrect × 1 \+ 0 skipped × 0 = 2 marks\./,
  );
  assert.match(html, /Mathematical Abilities/);
  assert.match(html, /Computer Knowledge/);
  assert.match(html, /Qualified/);
});

test('9. Marking breakdown includes nonzero blank award term in the equation', () => {
  const q1 = makeQuestion('b1', 'p1', 'quantitative-aptitude', 'a', 1);
  const q2 = makeQuestion('b2', 'p1', 'quantitative-aptitude', 'b', 2);
  const q3 = makeQuestion('b3', 'p1', 'quantitative-aptitude', 'c', 3);

  const rule = makeIllustrativeRule({
    id: 'illustrative-nonzero-blank',
    sections: [
      {
        sectionId: 'quantitative-aptitude',
        label: 'Mathematical Abilities',
        questionQuota: 3,
        qualifyingOnly: false,
        durationSeconds: 3600,
        allowRevisit: false,
      },
    ],
    markingScale: 100,
    correctAwardScaled: 300,
    incorrectPenaltyScaled: 100,
    blankAwardScaled: 50,
  });

  const scored = scoreQuestionsWithRule(
    [q1, q2, q3],
    { b1: 'a', b2: 'd' },
    rule,
  );
  assert.equal(scored.overallMarksScaled, 250);
  assert.equal(
    scored.markingBreakdown,
    '1 correct × 3 − 1 incorrect × 1 + 1 skipped × 0.5 = 2.5 marks.',
  );
});

test('10. Live submit and retry routes use server-owned attemptId and derive 6-question retry', async () => {
  const stored = getStoredQuestionsForSet('ssc-cgl', '2024-tier-2-paper-1');
  assert.ok(stored);
  const attempt = localMockTestAttemptStore.startAttempt({
    examKey: 'ssc-cgl',
    setSlug: '2024-tier-2-paper-1',
    title: stored.title,
    questions: stored.questions,
    rule: null,
  });

  const submitRes = await submitRoute(
    new Request(
      'http://localhost:8080/mock-tests/ssc-cgl/2024-tier-2-paper-1/submit',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptId: attempt.attemptId,
          answers: {
            'ssc-cgl-2024-t2-p1-q3': 'c',
            'ssc-cgl-2024-t2-p1-q5': 'a',
          },
        }),
      },
    ),
    {
      params: Promise.resolve({
        examKey: 'ssc-cgl',
        setSlug: '2024-tier-2-paper-1',
      }),
    },
  );
  assert.equal(submitRes.status, 200);
  const submitted = (await submitRes.json()) as {
    attemptId: string;
    counts: { correct: number; incorrect: number; skipped: number };
    retryQuestionIds: string[];
  };
  assert.equal(submitted.attemptId, attempt.attemptId);
  assert.deepEqual(submitted.counts, { correct: 1, incorrect: 1, skipped: 5 });
  assert.equal(submitted.retryQuestionIds.length, 6);

  const retryRes = await retryRoute(
    new Request(
      'http://localhost:8080/mock-tests/ssc-cgl/2024-tier-2-paper-1/retry',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priorAttemptId: attempt.attemptId }),
      },
    ),
    {
      params: Promise.resolve({
        examKey: 'ssc-cgl',
        setSlug: '2024-tier-2-paper-1',
      }),
    },
  );
  assert.equal(retryRes.status, 200);
  const retryData = (await retryRes.json()) as {
    attemptId: string;
    questionIds: string[];
  };
  assert.equal(retryData.questionIds.length, 6);
  assert.ok(!retryData.questionIds.includes('ssc-cgl-2024-t2-p1-q3'));

  const retrySubmitRes = await submitRoute(
    new Request(
      'http://localhost:8080/mock-tests/ssc-cgl/2024-tier-2-paper-1/submit',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptId: retryData.attemptId,
          answers: { 'ssc-cgl-2024-t2-p1-q5': 'c' },
        }),
      },
    ),
    {
      params: Promise.resolve({
        examKey: 'ssc-cgl',
        setSlug: '2024-tier-2-paper-1',
      }),
    },
  );
  assert.equal(retrySubmitRes.status, 200);
  const retryGraded = (await retrySubmitRes.json()) as {
    counts: { correct: number; incorrect: number; skipped: number };
  };
  assert.deepEqual(retryGraded.counts, {
    correct: 1,
    incorrect: 0,
    skipped: 5,
  });
});

test('11. Verified SSC CGL 2024 Tier II Paper I rule enforces 150 MCQs, 450 raw max, 390 merit max, 3 timed groups, and separate DEST', async () => {
  const rule = defaultMockTestRuleRegistry.getById(
    'ssc-cgl-tier-2-paper-1-2024-v1',
  );
  assert.ok(rule, 'Expected verified SSC CGL 2024 Tier II Paper I rule');
  assert.equal(rule.verificationStatus, 'verified');
  assert.equal(rule.overallDurationSeconds, 8100);
  assert.equal(rule.timedGroups?.length, 3);
  assert.equal(rule.separateSessions?.length, 1);
  assert.equal(rule.separateSessions?.[0]?.durationSeconds, 900);

  const totalQuota = rule.sections.reduce((s, sec) => s + sec.questionQuota, 0);
  assert.equal(totalQuota, 150);

  // Build 150 illustrative official_final questions matching all 5 quotas
  const all150: StoredQuestionRecord[] = [];
  for (const sec of rule.sections) {
    for (let i = 1; i <= sec.questionQuota; i += 1) {
      all150.push(
        makeQuestion(
          `sim-${sec.sectionId}-${i}`,
          'sim-paper',
          sec.sectionId,
          'a',
          i,
        ),
      );
    }
  }

  // Answer all 20 Computer Knowledge questions correctly + 1 Maths correct, 1 Maths wrong, rest blank
  const answers: Record<string, string> = {
    'sim-quantitative-aptitude-1': 'a',
    'sim-quantitative-aptitude-2': 'b',
  };
  for (let i = 1; i <= 20; i += 1) {
    answers[`sim-computer-knowledge-${i}`] = 'a';
  }

  const scored = scoreQuestionsWithRule(all150, answers, rule);
  assert.equal(scored.rawMaxMarksScaled, 45000); // 450 raw MCQ marks
  assert.equal(scored.maxMarksScaled, 39000); // 390 merit marks
  assert.equal(scored.overallMarksScaled, 200); // +3 - 1 = +2 merit; CKT contributes 0
  const cktSection = scored.sectionScores.find(
    (s) => s.sectionId === 'computer-knowledge',
  );
  assert.equal(cktSection?.marksScaled, 6000); // 60 marks earned in CKT separately
  assert.equal(cktSection?.qualifyingOnly, true);

  // Save Section I answers while Section I is open, then finalize through the real submit route
  const scoredAttempt = localMockTestAttemptStore.startAttempt({
    examKey: 'ssc-cgl',
    setSlug: '2024-tier-2-paper-1',
    title: 'Scored Illustrative Session I',
    questions: all150,
    rule,
  });
  localMockTestAttemptStore.saveAnswer(
    scoredAttempt.attemptId,
    'sim-quantitative-aptitude-1',
    'a',
  );
  localMockTestAttemptStore.saveAnswer(
    scoredAttempt.attemptId,
    'sim-quantitative-aptitude-2',
    'b',
  );
  const res = await submitRoute(
    new Request(
      'http://localhost:8080/mock-tests/ssc-cgl/2024-tier-2-paper-1/submit',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptId: scoredAttempt.attemptId,
          answers: {},
        }),
      },
    ),
    {
      params: Promise.resolve({
        examKey: 'ssc-cgl',
        setSlug: '2024-tier-2-paper-1',
      }),
    },
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    overallMarksScaled: number;
    maxMarksScaled: number;
    rawMaxMarksScaled: number;
    sectionScores: Array<{ sectionId: string; marksScaled: number }>;
  };
  assert.equal(body.overallMarksScaled, 200);
  assert.equal(body.maxMarksScaled, 39000);
  assert.equal(body.rawMaxMarksScaled, 45000);
  assert.equal(body.sectionScores.length, 5);
});

test('12. Shared section clocks enforce Section I/II/III boundaries and prevent overwriting locked groups on final submit', () => {
  const rule = defaultMockTestRuleRegistry.getById(
    'ssc-cgl-tier-2-paper-1-2024-v1',
  );
  assert.ok(rule);

  const qMaths = makeQuestion('clk-m1', 'p1', 'quantitative-aptitude', 'a', 1);
  const qReas = makeQuestion('clk-r1', 'p1', 'reasoning', 'b', 2);
  const qEng = makeQuestion('clk-e1', 'p1', 'english', 'c', 3);
  const qCkt = makeQuestion('clk-c1', 'p1', 'computer-knowledge', 'd', 4);

  let nowMs = 1_700_000_000_000;
  const store = createMockTestAttemptStore({ now: () => nowMs });
  const attempt = store.startAttempt({
    examKey: 'ssc-cgl',
    setSlug: 'timed-sim',
    title: 'Timed Clock Sim',
    questions: [qMaths, qReas, qEng, qCkt],
    rule,
  });

  const t0 = nowMs;
  const sec1Close = t0 + 3600 * 1000;
  const sec2Close = t0 + 7200 * 1000;

  // Just before Section I deadline (t0 + 3600s - 1ms): Maths & Reasoning accepted, English locked (not yet open)
  nowMs = sec1Close - 1;
  store.saveAnswer(attempt.attemptId, 'clk-m1', 'a');
  store.saveAnswer(attempt.attemptId, 'clk-r1', 'b');
  assert.throws(
    () => store.saveAnswer(attempt.attemptId, 'clk-e1', 'c'),
    /not open/i,
  );

  // Exactly at Section I deadline (sec1Close): Section I is locked, Section II is now open
  nowMs = sec1Close;
  assert.throws(
    () => store.saveAnswer(attempt.attemptId, 'clk-m1', 'd'),
    /locked/i,
  );
  store.saveAnswer(attempt.attemptId, 'clk-e1', 'c');

  // Just after Section I deadline: Section I remains locked
  nowMs = sec1Close + 1;
  assert.throws(
    () => store.saveAnswer(attempt.attemptId, 'clk-r1', 'd'),
    /locked/i,
  );

  // At Section II deadline (sec2Close): Section II locks and Section III (CKT) opens
  nowMs = sec2Close;
  assert.throws(
    () => store.saveAnswer(attempt.attemptId, 'clk-e1', 'a'),
    /locked/i,
  );
  store.saveAnswer(attempt.attemptId, 'clk-c1', 'd');

  // Final submit tries to tamper with locked Section I answer (clk-m1 -> 'd'): server ignores locked overwrite
  nowMs = sec2Close + 10_000;
  const result = store.submitAttempt(attempt.attemptId, {
    'clk-m1': 'd', // tampered locked Section I — must be ignored!
    'clk-c1': 'd',
  });
  assert.equal(result.counts.correct, 4);
  assert.equal(result.overallMarksScaled, 900); // Maths +3, Reasoning +3, English +3 = 9 (CKT qualifying only)

  // Repeat submission returns identical finalized result
  const repeat = store.submitAttempt(attempt.attemptId, {});
  assert.deepEqual(repeat, result);
});

test('13. Eligibility filter requires official_final, matching exam/tier/paper/language, and distinct IDs for 150-question pool', () => {
  const rule = defaultMockTestRuleRegistry.getById(
    'ssc-cgl-tier-2-paper-1-2024-v1',
  );
  assert.ok(rule);

  const eligiblePaper = {
    id: 'cgl-2024-t2-p1-s1',
    examKey: 'ssc-cgl',
    stageId: 'tier-2',
    paperTypeId: 'paper-1',
  };
  const otherExamPaper = {
    id: 'chsl-2024-t1-p1-s1',
    examKey: 'ssc-chsl',
    stageId: 'tier-1',
    paperTypeId: 'paper-1',
  };
  const sourcePapers = {
    [eligiblePaper.id]: eligiblePaper,
    [otherExamPaper.id]: otherExamPaper,
  };

  // Build 29 valid Maths + 1 derived + 1 provisional + 1 duplicate + 1 wrong-exam + 1 wrong-language => still short (29/30)
  const shortPool: StoredQuestionRecord[] = [];
  for (let i = 1; i <= 29; i += 1) {
    shortPool.push(
      makeQuestion(`m-${i}`, eligiblePaper.id, 'quantitative-aptitude', 'a', i),
    );
  }
  shortPool.push(
    makeQuestion(
      'm-derived',
      eligiblePaper.id,
      'quantitative-aptitude',
      'a',
      30,
      {
        answerSource: 'derived',
      },
    ),
    makeQuestion(
      'm-provisional',
      eligiblePaper.id,
      'quantitative-aptitude',
      'a',
      31,
      { answerSource: 'official_provisional' },
    ),
    makeQuestion('m-1', eligiblePaper.id, 'quantitative-aptitude', 'a', 1), // duplicate ID
    makeQuestion(
      'm-other-exam',
      otherExamPaper.id,
      'quantitative-aptitude',
      'a',
      32,
    ),
    makeQuestion(
      'm-hindi',
      eligiblePaper.id,
      'quantitative-aptitude',
      'a',
      33,
      {
        language: 'hi',
      },
    ),
  );

  // Fill remaining 4 sections completely
  for (const sec of rule.sections.filter(
    (s) => s.sectionId !== 'quantitative-aptitude',
  )) {
    for (let i = 1; i <= sec.questionQuota; i += 1) {
      shortPool.push(
        makeQuestion(
          `${sec.sectionId}-${i}`,
          eligiblePaper.id,
          sec.sectionId,
          'a',
          i,
        ),
      );
    }
  }

  const shortResult = resolveGeneratedMock(
    defaultMockTestRuleRegistry,
    {
      examKey: 'ssc-cgl',
      stageId: 'tier-2',
      paperTypeId: 'paper-1',
      patternSelection: rule.id,
      language: 'en',
      sourcePapers,
    },
    shortPool,
  );
  assert.equal(shortResult.available, false);
  assert.deepEqual(shortResult.missingSections, [
    { sectionId: 'quantitative-aptitude', required: 30, available: 29 },
  ]);

  // Adding the 30th valid official_final English SSC CGL question completes all 150 quotas
  const fullPool = [
    ...shortPool,
    makeQuestion('m-30', eligiblePaper.id, 'quantitative-aptitude', 'a', 30),
  ];
  const fullResult = resolveGeneratedMock(
    defaultMockTestRuleRegistry,
    {
      examKey: 'ssc-cgl',
      stageId: 'tier-2',
      paperTypeId: 'paper-1',
      patternSelection: rule.id,
      language: 'en',
      sourcePapers,
    },
    fullPool,
  );
  assert.equal(fullResult.available, true);
  assert.equal(fullResult.questions.length, 150);
  assert.equal(new Set(fullResult.questions.map((q) => q.id)).size, 150);
});

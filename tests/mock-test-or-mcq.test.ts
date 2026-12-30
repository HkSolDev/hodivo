import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  MockTestValidationError,
  getStoredQuestionsForSet,
  gradeQuestionList,
  isMultiSelectQuestion,
  isOrMatchQuestion,
  validateMockTestAnswer,
  type StoredQuestionRecord,
} from '../src/lib/mock-tests.js';
import {
  scoreQuestionsWithRule,
  type ExamRuleVersion,
} from '../src/lib/mock-test-rules.js';
import {
  MockTestImportValidationError,
  importCuratedPaperPayload,
  validateCuratedPaperImportPayload,
} from '../src/lib/mock-test-importer.js';
import {
  createMockTestDbAttemptStore,
  toSanitizedQuestion,
} from '../src/lib/mock-test-db-attempts.js';
import { MockTestResultsView } from '../components/mock-tests/mock-test-practice.js';
import { noExamRows } from './no-exam-rows.js';

function makeOrMcqQuestion(): StoredQuestionRecord {
  const base = getStoredQuestionsForSet('ssc-cgl', '2024-tier-2-paper-1')
    ?.questions[0];
  assert.ok(base);
  const [a, , , d] = base.options;
  return {
    ...base,
    correctOptionId: '',
    correctOptionIds: [a.id, d.id],
    answerMatchMode: 'any',
  };
}

test('OR-MCQ helpers distinguish OR-MCQ from MSQ and standard MCQ', () => {
  const orMcq = makeOrMcqQuestion();
  const msq: StoredQuestionRecord = {
    ...orMcq,
    answerMatchMode: 'exact',
  };
  const mcq: StoredQuestionRecord = {
    ...orMcq,
    correctOptionId: orMcq.options[0].id,
    correctOptionIds: [],
    answerMatchMode: 'exact',
  };

  assert.equal(isOrMatchQuestion(orMcq), true);
  assert.equal(isMultiSelectQuestion(orMcq), false);

  assert.equal(isOrMatchQuestion(msq), false);
  assert.equal(isMultiSelectQuestion(msq), true);

  assert.equal(isOrMatchQuestion(mcq), false);
  assert.equal(isMultiSelectQuestion(mcq), false);
});

test('OR-MCQ validation accepts single valid option string and rejects arrays or unknown options', () => {
  const question = makeOrMcqQuestion();
  const [a, b] = question.options;

  assert.doesNotThrow(() => validateMockTestAnswer(question, a.id));
  assert.doesNotThrow(() => validateMockTestAnswer(question, b.id));
  assert.doesNotThrow(() => validateMockTestAnswer(question, null));

  assert.throws(
    () => validateMockTestAnswer(question, [a.id]),
    MockTestValidationError,
  );
  assert.throws(
    () => validateMockTestAnswer(question, 'nonexistent-option'),
    MockTestValidationError,
  );
});

test('OR-MCQ grades any accepted single option as correct and marks review with answerMatchMode any', () => {
  const question = makeOrMcqQuestion();
  const [a, b, , d] = question.options;

  for (const [selection, expected] of [
    [a.id, 'correct'],
    [d.id, 'correct'],
    [b.id, 'incorrect'],
    [null, 'skipped'],
  ] as const) {
    const graded = gradeQuestionList([question], { [question.id]: selection });
    const item = graded.review[0];
    assert.equal(item.status, expected);
    assert.deepEqual(item.acceptedOptionIds, [a.id, d.id]);
    assert.equal(item.answerMatchMode, 'any');
    assert.equal(item.selectedOptionIds, undefined);
  }

  const msq: StoredQuestionRecord = {
    ...question,
    answerMatchMode: 'exact',
  };
  const msqReview = gradeQuestionList([msq], {
    [msq.id]: [a.id, d.id],
  }).review[0];
  assert.equal(msqReview.answerMatchMode, undefined);
});

test('OR-MCQ scoreQuestionsWithRule charges incorrectPenaltyScaled and keeps markingBreakdown exact', () => {
  const base = getStoredQuestionsForSet(
    'ssc-cgl',
    '2024-tier-2-paper-1',
  )?.questions;
  assert.ok(base && base.length >= 2);

  const q1 = makeOrMcqQuestion();
  const [a1, b1, , d1] = q1.options;
  const q2: StoredQuestionRecord = {
    ...base[1],
    id: `${base[1].id}-or-2`,
    correctOptionId: '',
    correctOptionIds: [base[1].options[0].id, base[1].options[2].id],
    answerMatchMode: 'any',
  };

  const rule: ExamRuleVersion = {
    id: 'test-or-mcq-rule',
    examKey: 'ssc-cgl',
    stageId: 'tier-2',
    paperTypeId: 'paper-1',
    version: 'v1',
    coveredCycles: [2024],
    verificationStatus: 'verified',
    sourceUrl: null,
    sourceReference: null,
    markingScale: 3,
    correctAwardScaled: 9,
    incorrectPenaltyScaled: 3,
    multiSelectIncorrectPenaltyScaled: 0,
    blankAwardScaled: 0,
    overallDurationSeconds: 3600,
    timedGroups: [],
    sections: [
      {
        sectionId: q1.sectionId,
        label: 'Section 1',
        questionQuota: 2,
        qualifyingOnly: false,
        qualifyingThresholdScaled: null,
        durationSeconds: 3600,
        allowRevisit: true,
      },
    ],
  };

  const scored = scoreQuestionsWithRule(
    [q1, q2],
    {
      [q1.id]: b1.id, // incorrect OR-MCQ -> -3 scaled (-1 mark)
      [q2.id]: q2.options[0].id, // correct OR-MCQ -> +9 scaled (+3 marks)
    },
    rule,
  );

  assert.equal(scored.review[0].marksScaled, -3);
  assert.equal(scored.review[1].marksScaled, 9);
  assert.equal(scored.overallMarksScaled, 6);
  assert.equal(
    scored.markingBreakdown,
    '1 correct × 3 − 1 incorrect × 1 + 0 skipped × 0 = 2 marks.',
  );

  // Confirm selecting the second accepted option also earns full marks
  const scoredSecondOption = scoreQuestionsWithRule(
    [q1, q2],
    {
      [q1.id]: d1.id,
      [q2.id]: a1.id,
    },
    rule,
  );
  assert.equal(scoredSecondOption.review[0].marksScaled, 9);
});

test('validateCuratedPaperImportPayload validates OR-MCQ payloads and rejects invalid ones', () => {
  const makePayload = (questionOverride: Record<string, unknown>) => ({
    mode: 'count-only',
    paper: {
      exam: {
        groupId: 'ssc',
        groupLabel: 'SSC',
        examKey: 'ssc-cgl',
        examName: 'SSC CGL',
      },
      sourcePaper: {
        sourcePaperId: 'ssc-cgl-2024-t2-p1',
        setSlug: '2024-tier-2-paper-1',
        title: 'SSC CGL 2024 Tier 2 Paper 1',
        examCycleYear: 2024,
        stageId: 'tier-2',
        stageLabel: 'Tier II',
        paperTypeId: 'paper-1',
        paperTypeLabel: 'Paper I',
        sittingDate: null,
        shift: null,
        verificationStatus: 'verified',
      },
      questionIds: ['q-1'],
      questions: [
        {
          id: 'q-1',
          sourcePaperId: 'ssc-cgl-2024-t2-p1',
          sourceQuestionNumber: 1,
          sectionId: 'mathematics',
          topicId: 'algebra',
          language: 'en',
          prompt: 'Which options are correct?',
          options: [
            { id: 'a', text: 'Option A' },
            { id: 'b', text: 'Option B' },
            { id: 'c', text: 'Option C' },
            { id: 'd', text: 'Option D' },
          ],
          answerSource: 'official_final',
          explanation: 'Both A and D are accepted.',
          ...questionOverride,
        },
      ],
    },
  });

  // Valid OR-MCQ
  assert.doesNotThrow(() =>
    validateCuratedPaperImportPayload(
      makePayload({
        answerMatchMode: 'any',
        correctOptionIds: ['a', 'd'],
      }),
    ),
  );

  // Rejects < 2 options in correctOptionIds
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(
        makePayload({
          answerMatchMode: 'any',
          correctOptionIds: ['a'],
        }),
      ),
    MockTestImportValidationError,
  );

  // Rejects correctOptionId alongside answerMatchMode: 'any'
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(
        makePayload({
          answerMatchMode: 'any',
          correctOptionId: 'a',
          correctOptionIds: ['a', 'd'],
        }),
      ),
    MockTestImportValidationError,
  );

  // Rejects invalid answerMatchMode value
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(
        makePayload({
          answerMatchMode: 'all',
          correctOptionIds: ['a', 'd'],
        }),
      ),
    MockTestImportValidationError,
  );

  // Rejects duplicate IDs in correctOptionIds
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(
        makePayload({
          answerMatchMode: 'any',
          correctOptionIds: ['a', 'a'],
        }),
      ),
    MockTestImportValidationError,
  );
});

test('importCuratedPaperPayload rejects invalid runtime answerMatchMode in validateQuestionList', async () => {
  const makeDirectPayload = (answerMatchMode: unknown) => ({
    mode: 'count-only' as const,
    paper: {
      exam: {
        groupId: 'ssc',
        groupLabel: 'SSC',
        examKey: 'ssc-cgl',
        examName: 'SSC CGL',
      },
      sourcePaper: {
        sourcePaperId: 'ssc-cgl-2024-t2-p1',
        setSlug: '2024-tier-2-paper-1',
        title: 'SSC CGL 2024 Tier 2 Paper 1',
        examCycleYear: 2024,
        stageId: 'tier-2',
        stageLabel: 'Tier II',
        paperTypeId: 'paper-1',
        paperTypeLabel: 'Paper I',
        sittingDate: null,
        shift: null,
        verificationStatus: 'verified',
      },
      questionIds: ['q-1'],
      questions: [
        {
          id: 'q-1',
          sourcePaperId: 'ssc-cgl-2024-t2-p1',
          sourceQuestionNumber: 1,
          sectionId: 'mathematics',
          topicId: 'algebra',
          language: 'en',
          prompt: 'Which options are correct?',
          options: [
            { id: 'a', text: 'Option A' },
            { id: 'b', text: 'Option B' },
          ],
          correctOptionIds: ['a', 'b'],
          answerMatchMode: answerMatchMode as never,
          answerSource: 'official_final',
          explanation: 'A or B',
        },
      ],
    },
  });

  await assert.rejects(
    () => importCuratedPaperPayload({} as never, makeDirectPayload('all')),
    /invalid answerMatchMode/i,
  );
  await assert.rejects(
    () => importCuratedPaperPayload({} as never, makeDirectPayload(null)),
    /invalid answerMatchMode/i,
  );
});

test('Anti-leak: pre-submit payloads omit answerMatchMode, keys, and allowsMultiple for OR-MCQ', async () => {
  const orMcqRow = {
    id: 'q-or-1',
    sourcePaperId: 'ssc-cgl-2024-t2-p1',
    sourceQuestionNumber: 1,
    sectionId: 'mathematics',
    topicId: 'algebra',
    language: 'en',
    prompt: 'OR-MCQ prompt',
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
      { id: 'c', text: 'C' },
      { id: 'd', text: 'D' },
    ],
    correctOptionId: '',
    correctOptionIds: ['a', 'd'],
    answerMatchMode: 'any' as const,
    explanation: 'A or D',
    answerSource: 'official_final' as const,
    officialQuestionId: null,
    questionType: 'single-choice' as const,
  };

  const sanitizedOr = toSanitizedQuestion(orMcqRow);
  assert.equal('answerMatchMode' in sanitizedOr, false);
  assert.equal('correctOptionId' in sanitizedOr, false);
  assert.equal('correctOptionIds' in sanitizedOr, false);
  assert.equal('allowsMultiple' in sanitizedOr, false);

  const sanitizedMsq = toSanitizedQuestion({
    ...orMcqRow,
    id: 'q-msq-1',
    answerMatchMode: 'exact',
  });
  assert.equal(sanitizedMsq.allowsMultiple, true);
  assert.equal('answerMatchMode' in sanitizedMsq, false);

  const fakeDb = {
    mockTestExam: noExamRows,
    examRuleVersion: { findMany: async () => [] },
    mockTestSet: {
      findUnique: async () => ({
        id: 'ssc-cgl:2024-tier-2-paper-1',
        examKey: 'ssc-cgl',
        setSlug: '2024-tier-2-paper-1',
        title: 'Test Paper',
        ruleVersionId: null,
        questionIds: ['q-or-1', 'q-msq-1'],
        ruleVersion: null,
      }),
    },
    mockQuestion: {
      findMany: async () => [
        {
          id: 'q-or-1',
          sourcePaperId: 'ssc-cgl-2024-t2-p1',
          sourceQuestionNumber: 1,
          section: 'mathematics',
          topic: 'algebra',
          language: 'en',
          prompt: 'OR-MCQ prompt',
          options: orMcqRow.options,
          correctOptionId: '',
          correctOptionIds: ['a', 'd'],
          answerMatchMode: 'any',
          explanation: 'A or D',
          answerSource: 'official_final',
        },
        {
          id: 'q-msq-1',
          sourcePaperId: 'ssc-cgl-2024-t2-p1',
          sourceQuestionNumber: 2,
          section: 'mathematics',
          topic: 'algebra',
          language: 'en',
          prompt: 'MSQ prompt',
          options: orMcqRow.options,
          correctOptionId: '',
          correctOptionIds: ['a', 'd'],
          answerMatchMode: 'exact',
          explanation: 'A and D',
          answerSource: 'official_final',
        },
      ],
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        examRuleVersion: { findMany: async () => [] },
        mockTestAttempt: {
          create: async ({ data }: { data: object }) => ({
            id: 'attempt-1',
            ...data,
          }),
        },
        syncOutbox: { create: async () => ({ id: 'outbox-1' }) },
      }),
  };

  const store = createMockTestDbAttemptStore(fakeDb as never);
  const clientSet = await store.getSetForClient(
    'ssc-cgl',
    '2024-tier-2-paper-1',
  );
  assert.ok(clientSet);
  assert.equal('questions' in clientSet, false);
  const attempt = await store.startAttempt({
    examKey: clientSet.examKey,
    setSlug: clientSet.setSlug,
    ownerToken: 'user:test-user',
  });
  assert.ok(attempt);
  const [clientOr, clientMsq] = attempt.questions;
  assert.equal('answerMatchMode' in clientOr, false);
  assert.equal('allowsMultiple' in clientOr, false);
  assert.equal('correctOptionId' in clientOr, false);
  assert.equal('correctOptionIds' in clientOr, false);
  assert.equal(clientMsq.allowsMultiple, true);
  assert.equal('answerMatchMode' in clientMsq, false);
});

test('MockTestResultsView renders "or" for OR-MCQ accepted options and "," for MSQ', () => {
  const q1 = makeOrMcqQuestion();
  const [a, , , d] = q1.options;
  const q2: StoredQuestionRecord = {
    ...q1,
    id: `${q1.id}-msq`,
    sourceQuestionNumber: 2,
    answerMatchMode: 'exact',
  };

  const clientSet = {
    examKey: 'ssc-cgl',
    examName: 'SSC CGL',
    setSlug: '2024-tier-2-paper-1',
    kind: 'source-paper' as const,
    title: 'Test Paper',
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper I',
    examCycleYear: 2024,
    sittingDate: null,
    shift: null,
    verificationStatus: 'verified' as const,
    previewNote: '',
    questionCount: 2,
    questions: [
      {
        id: q1.id,
        sourcePaperId: q1.sourcePaperId,
        sourceQuestionNumber: q1.sourceQuestionNumber,
        sectionId: q1.sectionId,
        sectionLabel: 'Section 1',
        topicId: q1.topicId,
        topicLabel: 'Topic 1',
        prompt: q1.prompt,
        options: q1.options,
      },
      {
        allowsMultiple: true,
        id: q2.id,
        sourcePaperId: q2.sourcePaperId,
        sourceQuestionNumber: q2.sourceQuestionNumber,
        sectionId: q2.sectionId,
        sectionLabel: 'Section 1',
        topicId: q2.topicId,
        topicLabel: 'Topic 1',
        prompt: q2.prompt,
        options: q2.options,
      },
    ],
  };

  const graded = gradeQuestionList([q1, q2], {
    [q1.id]: a.id,
    [q2.id]: [a.id, d.id],
  });

  const html = renderToStaticMarkup(
    React.createElement(MockTestResultsView, {
      set: clientSet,
      result: {
        examKey: 'ssc-cgl',
        setSlug: '2024-tier-2-paper-1',
        title: 'Test Paper',
        ...graded,
      },
    }),
  );

  assert.match(html, /Accepted answer:/);
  assert.match(html, /Accepted options:/);
  assert.match(html, / or /);
});

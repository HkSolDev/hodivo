import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import {
  MockTestValidationError,
  NAT_MAX_LENGTH,
  gradeQuestionList,
  isNatAnswerInRange,
  isNatQuestion,
  normalizeNatInput,
  parseNatAnswer,
  resolveQuestionType,
  validateMockTestAnswer,
  type StoredQuestionRecord,
} from '../src/lib/mock-tests.js';
import {
  MockTestRuleRegistry,
  scoreQuestionsWithRule,
  type ExamRuleVersion,
} from '../src/lib/mock-test-rules.js';
import {
  createMockTestDbAttemptStore,
  toSanitizedQuestion,
  toStoredQuestion,
} from '../src/lib/mock-test-db-attempts.js';
import { registerMockTestRoutes } from '../src/routes/mock-tests.js';
import { noExamRows } from './no-exam-rows.js';

function makeNatQuestion(
  overrides: Partial<StoredQuestionRecord> = {},
): StoredQuestionRecord {
  return {
    id: 'gate-ee-2024-nat-1',
    sourcePaperId: 'gate-ee-2024',
    sourceQuestionNumber: 1,
    officialQuestionId: null,
    language: 'en',
    questionType: 'nat',
    sectionId: 'electrical-circuits',
    topicId: 'dc-circuits',
    prompt: 'Compute the node voltage in volts.',
    options: [],
    correctOptionId: '',
    natMin: -13.9,
    natMax: -13.7,
    answerSource: 'official_final',
    explanation: 'Node voltage is -13.80 V.',
    ...overrides,
  };
}

function makeRule(overrides: Partial<ExamRuleVersion> = {}): ExamRuleVersion {
  return {
    id: 'test-nat-rule',
    examKey: 'gate-ee',
    stageId: 'gate-ee',
    paperTypeId: 'ee',
    version: 'v1',
    coveredCycles: [2024],
    verificationStatus: 'verified',
    sourceUrl: null,
    sourceReference: null,
    overallDurationSeconds: 3600,
    sections: [
      {
        sectionId: 'electrical-circuits',
        label: 'Electrical Circuits',
        questionQuota: 4,
        qualifyingOnly: false,
        durationSeconds: 3600,
        allowRevisit: true,
      },
    ],
    markingScale: 3,
    correctAwardScaled: 9,
    incorrectPenaltyScaled: 3,
    blankAwardScaled: 0,
    ...overrides,
  };
}

test('NAT parsing, normalization, and question-type resolution', () => {
  assert.equal(normalizeNatInput(''), null);
  assert.equal(normalizeNatInput('   \t\n  '), null);
  assert.equal(normalizeNatInput('  -13.80  '), '-13.80');

  assert.equal(parseNatAnswer('14'), 14);
  assert.equal(parseNatAnswer('0.25'), 0.25);
  assert.equal(parseNatAnswer('.5'), 0.5);
  assert.equal(parseNatAnswer('+0.25'), 0.25);
  assert.equal(parseNatAnswer('-13.80'), -13.8);
  assert.equal(parseNatAnswer('14.00'), 14);
  assert.equal(parseNatAnswer('  14.00  '), 14);

  assert.equal(parseNatAnswer(''), null);
  assert.equal(parseNatAnswer('   '), null);
  assert.equal(parseNatAnswer('1e2'), null);
  assert.equal(parseNatAnswer('NaN'), null);
  assert.equal(parseNatAnswer('Infinity'), null);
  assert.equal(parseNatAnswer('-Infinity'), null);
  assert.equal(parseNatAnswer('1 2'), null);
  assert.equal(parseNatAnswer('1,000'), null);
  assert.equal(parseNatAnswer('14V'), null);
  assert.equal(parseNatAnswer('1'.repeat(NAT_MAX_LENGTH + 1)), null);

  assert.equal(resolveQuestionType({ questionType: 'nat' }), 'nat');
  assert.equal(
    resolveQuestionType({ correctOptionIds: ['a', 'c'] }),
    'multi-select',
  );
  assert.equal(
    resolveQuestionType({
      questionType: 'single-choice',
      correctOptionIds: ['a', 'c'],
      answerMatchMode: 'any',
    }),
    'single-choice',
  );
  assert.equal(resolveQuestionType({}), 'single-choice');
  assert.equal(isNatQuestion({ questionType: 'nat' }), true);
  assert.equal(isNatQuestion({ questionType: 'single-choice' }), false);
});

test('NAT tolerance boundaries', () => {
  assert.equal(isNatAnswerInRange(10, 10, 12), true);
  assert.equal(isNatAnswerInRange(12, 10, 12), true);
  assert.equal(isNatAnswerInRange(10 - 5e-10, 10, 12), true);
  assert.equal(isNatAnswerInRange(12 + 5e-10, 10, 12), true);
  assert.equal(isNatAnswerInRange(10 - 0.01, 10, 12), false);
  assert.equal(isNatAnswerInRange(12 + 0.01, 10, 12), false);

  assert.equal(isNatAnswerInRange(-0.45, -0.5, -0.4), true);
  assert.equal(isNatAnswerInRange(-0.5 - 5e-10, -0.5, -0.4), true);
  assert.equal(isNatAnswerInRange(-0.39, -0.5, -0.4), false);

  assert.equal(isNatAnswerInRange(parseNatAnswer('14.00')!, 14, 14), true);
  assert.equal(isNatAnswerInRange(14, 14, 14), true);
  assert.equal(isNatAnswerInRange(14, 15, 14), false);
});

test('NAT validateMockTestAnswer and gradeQuestionList behavior', () => {
  const nat = makeNatQuestion();

  assert.doesNotThrow(() => validateMockTestAnswer(nat, null));
  assert.doesNotThrow(() => validateMockTestAnswer(nat, undefined));
  assert.doesNotThrow(() => validateMockTestAnswer(nat, ''));
  assert.doesNotThrow(() => validateMockTestAnswer(nat, '   '));
  assert.doesNotThrow(() => validateMockTestAnswer(nat, '-13.80'));

  assert.throws(
    () => validateMockTestAnswer(nat, ['1']),
    MockTestValidationError,
  );
  assert.throws(
    () => validateMockTestAnswer(nat, 'abc'),
    MockTestValidationError,
  );
  assert.throws(
    () => validateMockTestAnswer(nat, '1e2'),
    MockTestValidationError,
  );

  const correct = gradeQuestionList([nat], { [nat.id]: ' -13.80 ' }).review[0]!;
  assert.equal(correct.questionType, 'nat');
  assert.equal(correct.status, 'correct');
  assert.equal(correct.submittedText, '-13.80');
  assert.deepEqual(correct.natRange, { min: -13.9, max: -13.7 });
  assert.equal(correct.derivedAnswerOptionId, '');

  const incorrect = gradeQuestionList([nat], { [nat.id]: '10' }).review[0]!;
  assert.equal(incorrect.status, 'incorrect');
  assert.equal(incorrect.submittedText, '10');
  assert.deepEqual(incorrect.natRange, { min: -13.9, max: -13.7 });
  assert.equal(incorrect.derivedAnswerOptionId, '');

  const skipped = gradeQuestionList([nat], { [nat.id]: '   ' }).review[0]!;
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.submittedText, null);
  assert.deepEqual(skipped.natRange, { min: -13.9, max: -13.7 });
  assert.equal(skipped.derivedAnswerOptionId, '');

  const missingBounds = makeNatQuestion({ natMin: null, natMax: null });
  assert.throws(
    () => gradeQuestionList([missingBounds], { [missingBounds.id]: '5' }),
    MockTestValidationError,
  );

  const invertedBounds = makeNatQuestion({ natMin: 10, natMax: 5 });
  assert.throws(
    () => gradeQuestionList([invertedBounds], { [invertedBounds.id]: '7' }),
    MockTestValidationError,
  );
});

test('scoreQuestionsWithRule handles NAT, OR-MCQ, and MSQ penalties and markingBreakdown', () => {
  const nat = makeNatQuestion({ id: 'q-nat' });
  const orMcq: StoredQuestionRecord = {
    id: 'q-or',
    sourcePaperId: 'gate-ee-2024',
    sourceQuestionNumber: 2,
    officialQuestionId: null,
    language: 'en',
    questionType: 'single-choice',
    sectionId: 'electrical-circuits',
    topicId: 'dc-circuits',
    prompt: 'OR-MCQ',
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
      { id: 'c', text: 'C' },
      { id: 'd', text: 'D' },
    ],
    correctOptionId: '',
    correctOptionIds: ['a', 'c'],
    answerMatchMode: 'any',
    answerSource: 'official_final',
  };
  const msq: StoredQuestionRecord = {
    ...orMcq,
    id: 'q-msq',
    sourceQuestionNumber: 3,
    questionType: 'multi-select',
    answerMatchMode: 'exact',
  };

  const defaultPenaltyRule = makeRule({
    multiSelectIncorrectPenaltyScaled: 1,
  });
  const defaultScored = scoreQuestionsWithRule(
    [nat, orMcq, msq],
    {
      'q-nat': '999', // incorrect NAT -> default penalty 0
      'q-or': 'b', // incorrect OR-MCQ -> incorrectPenaltyScaled (3)
      'q-msq': ['b'], // incorrect MSQ -> multiSelectIncorrectPenaltyScaled (1)
    },
    defaultPenaltyRule,
  );
  assert.equal(defaultScored.review[0]!.marksScaled, 0);
  assert.equal(defaultScored.review[1]!.marksScaled, -3);
  assert.equal(defaultScored.review[2]!.marksScaled, -1);
  assert.equal(defaultScored.overallMarksScaled, -4);
  assert.equal(
    defaultScored.markingBreakdown,
    'Earned 0 − deducted 1⅓ = −1⅓ marks.',
  );

  // Explicit NAT penalty on an unweighted paper switches breakdown to Earned/deducted
  const explicitNatRule = makeRule({
    natIncorrectPenaltyScaled: 2,
  });
  const natOnlyScored = scoreQuestionsWithRule(
    [nat],
    { 'q-nat': '999' },
    explicitNatRule,
  );
  assert.equal(natOnlyScored.review[0]!.marksScaled, -2);
  assert.equal(natOnlyScored.overallMarksScaled, -2);
  assert.equal(
    natOnlyScored.markingBreakdown,
    'Earned 0 − deducted ⅔ = −⅔ marks.',
  );

  // Validation rejects negative or non-integer natIncorrectPenaltyScaled
  const registry = new MockTestRuleRegistry();
  assert.throws(
    () =>
      registry.register(
        makeRule({ id: 'bad-neg', natIncorrectPenaltyScaled: -1 }),
      ),
    MockTestValidationError,
  );
  assert.throws(
    () =>
      registry.register(
        makeRule({ id: 'bad-float', natIncorrectPenaltyScaled: 1.5 }),
      ),
    MockTestValidationError,
  );
  assert.throws(
    () =>
      scoreQuestionsWithRule(
        [nat],
        { 'q-nat': '999' },
        makeRule({ natIncorrectPenaltyScaled: -2 }),
      ),
    MockTestValidationError,
  );
});

test('toStoredQuestion and toSanitizedQuestion preserve legacy MSQ and strip NAT keys', () => {
  const legacyMsq = toStoredQuestion({
    id: 'legacy-msq-1',
    sourcePaperId: 'gate-ee-2023',
    sourceQuestionNumber: 10,
    section: 'electrical-circuits',
    topic: 'dc-circuits',
    language: 'en',
    prompt: 'Legacy MSQ',
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
      { id: 'c', text: 'C' },
    ],
    correctOptionId: '',
    correctOptionIds: ['a', 'c'],
    explanation: 'A and C',
    answerSource: 'official_final',
  });
  assert.equal(legacyMsq.questionType, 'multi-select');
  assert.equal(toSanitizedQuestion(legacyMsq).allowsMultiple, true);

  const storedNat = toStoredQuestion({
    id: 'nat-row-1',
    sourcePaperId: 'gate-ee-2024',
    sourceQuestionNumber: 11,
    section: 'electrical-circuits',
    topic: 'dc-circuits',
    language: 'en',
    questionType: 'nat',
    prompt: 'NAT prompt',
    options: [{ id: 'stale', text: 'Should be cleared' }],
    correctOptionId: 'stale',
    natMin: -13.9,
    natMax: -13.7,
    explanation: 'Secret answer -13.80',
    answerSource: 'official_final',
  });
  assert.equal(storedNat.questionType, 'nat');
  assert.deepEqual(storedNat.options, []);
  assert.equal(storedNat.correctOptionId, '');
  assert.equal(storedNat.natMin, -13.9);
  assert.equal(storedNat.natMax, -13.7);

  const sanitizedNat = toSanitizedQuestion(storedNat);
  assert.equal(sanitizedNat.questionType, 'nat');
  assert.deepEqual(sanitizedNat.options, []);
  assert.equal('natMin' in sanitizedNat, false);
  assert.equal('natMax' in sanitizedNat, false);
  assert.equal('answerMatchMode' in sanitizedNat, false);
  assert.equal('correctOptionId' in sanitizedNat, false);
  assert.equal('correctOptionIds' in sanitizedNat, false);
  assert.equal('allowsMultiple' in sanitizedNat, false);
});

test('Mock test routes normalize blank NAT strings, reject bad inputs, and never leak NAT bounds pre-submit', async () => {
  const natRow = {
    id: 'gate-ee-2024-nat-1',
    sourcePaperId: 'gate-ee-2024',
    sourceQuestionNumber: 1,
    section: 'electrical-circuits',
    topic: 'dc-circuits',
    language: 'en',
    questionType: 'nat',
    prompt: 'Compute voltage.',
    options: [],
    correctOptionId: '',
    correctOptionIds: [],
    answerMatchMode: 'exact',
    natMin: -13.9,
    natMax: -13.7,
    explanation: 'Secret NAT explanation',
    answerSource: 'official_final',
  };

  let savedAttemptState: {
    id: string;
    status: string;
    selections: Record<string, unknown>;
    result: unknown;
    questionSnapshots: unknown;
    questionIds: string[];
    ownerToken: string;
    set: { examKey: string; setSlug: string; title: string };
    ruleVersion: null;
    ruleVersionId: null;
    priorAttemptId: null;
    createdAt: Date;
    setId: string;
  } = {
    id: 'attempt-nat-1',
    status: 'in_progress',
    selections: {},
    result: null,
    questionSnapshots: [toStoredQuestion(natRow)],
    questionIds: [natRow.id],
    ownerToken: 'user:test-user',
    set: { examKey: 'gate-ee', setSlug: '2024', title: 'GATE EE 2024' },
    ruleVersion: null,
    ruleVersionId: null,
    priorAttemptId: null,
    createdAt: new Date(),
    setId: 'set-nat-1',
  };

  const fakePrisma = {
    mockTestExam: noExamRows,
    mockTestSet: {
      findUnique: async () => ({
        id: 'set-nat-1',
        examKey: 'gate-ee',
        setSlug: '2024',
        title: 'GATE EE 2024',
        seoTitle: null,
        isCountOnly: true,
        ruleVersionId: null,
        questionIds: [natRow.id],
      }),
    },
    mockQuestion: {
      findMany: async () => [natRow],
    },
    examRuleVersion: { findMany: async () => [] },
    mockTestAttempt: {
      create: async (args: { data: Record<string, unknown> }) => {
        savedAttemptState = {
          ...savedAttemptState,
          questionSnapshots: args.data.questionSnapshots,
          questionIds: args.data.questionIds as string[],
          selections: {},
          status: 'in_progress',
          result: null,
        };
        return { id: savedAttemptState.id };
      },
      findUnique: async () => savedAttemptState,
      updateMany: async (args: { data: Record<string, unknown> }) => {
        savedAttemptState = {
          ...savedAttemptState,
          ...(args.data.selections
            ? { selections: args.data.selections as Record<string, unknown> }
            : {}),
          ...(args.data.status ? { status: args.data.status as string } : {}),
          ...(args.data.result !== undefined
            ? { result: args.data.result }
            : {}),
        };
        return { count: 1 };
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        // Saves and submit lock the attempt row first.
        $queryRaw: async () => [{ id: 'locked' }],
        mockTestExam: noExamRows,
        examRuleVersion: { findMany: async () => [] },
        mockTestAttempt: fakePrisma.mockTestAttempt,
        syncOutbox: {
          create: async () => ({ id: 'outbox-nat-1' }),
        },
      }),
  };

  const store = createMockTestDbAttemptStore(fakePrisma as never);
  const auth = {
    api: {
      getSession: async () => ({
        user: { id: 'test-user', email: 'student@example.com' },
        session: {
          id: 'test-session',
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
    },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];

  const app = Fastify();
  try {
    registerMockTestRoutes(
      app,
      auth,
      fakePrisma as never,
      fakePrisma as never,
      store,
    );

    const setRes = await app.inject('/api/mock-tests/gate-ee/2024');
    assert.equal(setRes.statusCode, 200);
    assert.equal('questions' in setRes.json(), false);
    assert.doesNotMatch(
      setRes.body,
      /natMin|natMax|answerMatchMode|correctOptionId|correctOptionIds|allowsMultiple|Secret NAT explanation/,
    );

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/gate-ee/2024/start',
    });
    assert.equal(startRes.statusCode, 200);
    assert.equal(startRes.json().questions[0].questionType, 'nat');
    assert.deepEqual(startRes.json().questions[0].options, []);
    assert.doesNotMatch(
      startRes.body,
      /natMin|natMax|answerMatchMode|correctOptionId|correctOptionIds|allowsMultiple|Secret NAT explanation/,
    );

    // "" and "   " normalize to null (200)
    for (const blank of ['', '   ']) {
      const blankRes = await app.inject({
        method: 'POST',
        url: '/api/mock-tests/gate-ee/2024/answer',
        payload: {
          attemptId: 'attempt-nat-1',
          questionId: natRow.id,
          optionId: blank,
        },
      });
      assert.equal(blankRes.statusCode, 200);
      assert.equal(blankRes.json().acceptedAnswers[natRow.id], null);
    }

    // Arrays containing empty/whitespace strings return 400
    for (const badArray of [[''], ['   '], ['a', '   ']]) {
      const arrRes = await app.inject({
        method: 'POST',
        url: '/api/mock-tests/gate-ee/2024/answer',
        payload: {
          attemptId: 'attempt-nat-1',
          questionId: natRow.id,
          optionId: badArray,
        },
      });
      assert.equal(arrRes.statusCode, 400);
    }

    // Invalid NAT strings return 400
    for (const badNat of ['abc', '1e2']) {
      const badRes = await app.inject({
        method: 'POST',
        url: '/api/mock-tests/gate-ee/2024/answer',
        payload: {
          attemptId: 'attempt-nat-1',
          questionId: natRow.id,
          optionId: badNat,
        },
      });
      assert.equal(badRes.statusCode, 400);
    }

    // Valid decimal saved
    const validSaveRes = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/gate-ee/2024/answer',
      payload: {
        attemptId: 'attempt-nat-1',
        questionId: natRow.id,
        optionId: '-13.80',
      },
    });
    assert.equal(validSaveRes.statusCode, 200);
    assert.equal(validSaveRes.json().acceptedAnswers[natRow.id], '-13.80');

    // Submit with whitespace-only normalizes to null (skipped, 200)
    const submitBlankRes = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/gate-ee/2024/submit',
      payload: {
        attemptId: 'attempt-nat-1',
        answers: { [natRow.id]: '   ' },
      },
    });
    assert.equal(submitBlankRes.statusCode, 200);
    assert.equal(submitBlankRes.json().counts.skipped, 1);
    assert.equal(submitBlankRes.json().review[0].questionType, 'nat');
    assert.equal(submitBlankRes.json().review[0].submittedText, null);
    assert.deepEqual(submitBlankRes.json().review[0].natRange, {
      min: -13.9,
      max: -13.7,
    });

    // Fresh attempt: submit with invalid NAT returns 400, valid "-13.80" returns 200 correct
    savedAttemptState = {
      ...savedAttemptState,
      status: 'in_progress',
      selections: {},
      result: null,
    };
    const badSubmitRes = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/gate-ee/2024/submit',
      payload: {
        attemptId: 'attempt-nat-1',
        answers: { [natRow.id]: '1e2' },
      },
    });
    assert.equal(badSubmitRes.statusCode, 400);

    const badArraySubmitRes = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/gate-ee/2024/submit',
      payload: {
        attemptId: 'attempt-nat-1',
        answers: { [natRow.id]: [''] },
      },
    });
    assert.equal(badArraySubmitRes.statusCode, 400);

    const validSubmitRes = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/gate-ee/2024/submit',
      payload: {
        attemptId: 'attempt-nat-1',
        answers: { [natRow.id]: '-13.80' },
      },
    });
    assert.equal(validSubmitRes.statusCode, 200);
    assert.equal(validSubmitRes.json().counts.correct, 1);
    assert.equal(validSubmitRes.json().review[0].submittedText, '-13.80');
  } finally {
    await app.close();
  }
});

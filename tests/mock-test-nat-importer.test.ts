import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '../generated/prisma/index.js';
import {
  MockTestImportValidationError,
  importCuratedPaperPayload,
  validateCuratedPaperImportPayload,
  type CuratedPaperImportPayload,
  type RawExamRuleJson,
} from '../src/lib/mock-test-importer.js';
import { noExamRows } from './no-exam-rows.js';

interface UpsertCall {
  where: { id: string };
  create: Record<string, unknown>;
  update: Record<string, unknown>;
}

interface FakeDbOptions {
  existingRule?: { id: string; config: unknown } | null;
}

function createFakeDb(options?: FakeDbOptions): {
  db: PrismaClient;
  questionUpserts: UpsertCall[];
  ruleCreates: Record<string, unknown>[];
  setUpserts: UpsertCall[];
  storedRules: Map<string, { id: string; examKey: string; config: unknown }>;
} {
  const questionUpserts: UpsertCall[] = [];
  const ruleCreates: Record<string, unknown>[] = [];
  const setUpserts: UpsertCall[] = [];
  const storedRules = new Map<
    string,
    { id: string; examKey: string; config: unknown }
  >();

  if (options?.existingRule) {
    const config = options.existingRule.config;
    const examKey =
      config && typeof config === 'object' && 'examKey' in config
        ? String((config as Record<string, unknown>).examKey)
        : 'gate-cs';
    storedRules.set(options.existingRule.id, {
      id: options.existingRule.id,
      examKey,
      config,
    });
  }

  const tx = {
    examRuleVersion: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        storedRules.get(where.id) ?? null,
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        ruleCreates.push(data);
        storedRules.set(String(data.id), {
          id: String(data.id),
          examKey: String(data.examKey),
          config: data.config,
        });
        return data;
      },
    },
    mockQuestion: {
      upsert: async (call: UpsertCall) => {
        questionUpserts.push(call);
        return call.create;
      },
    },
    mockTestExam: noExamRows,
    mockTestSet: {
      upsert: async (call: UpsertCall) => {
        setUpserts.push(call);
        return call.create;
      },
    },
    syncOutbox: undefined,
  };

  const db = {
    mockQuestion: {
      findMany: async () => [],
    },
    $transaction: async <T>(
      fn: (client: typeof tx) => Promise<T>,
    ): Promise<T> => fn(tx),
  };

  return {
    db: db as unknown as PrismaClient,
    questionUpserts,
    ruleCreates,
    setUpserts,
    storedRules,
  };
}

function makeRule(overrides?: Partial<RawExamRuleJson>): RawExamRuleJson {
  return {
    id: 'gate-cs-2025-v1',
    examKey: 'gate-cs',
    stageId: 'paper-1',
    paperTypeId: 'set-1',
    version: 'v1',
    coveredCycles: [2025],
    verificationStatus: 'verified',
    sources: [],
    sections: [
      {
        sectionId: 'cs',
        label: 'Computer Science',
        questionQuota: 1,
        qualifyingOnly: false,
        durationSeconds: 3600,
        allowRevisit: true,
      },
    ],
    markingScale: 1,
    correctAwardScaled: 2,
    incorrectPenaltyScaled: 1,
    natIncorrectPenaltyScaled: 0,
    blankAwardScaled: 0,
    overallDurationSeconds: 3600,
    ...overrides,
  };
}

function makeRawPayload(
  questionOverride: Record<string, unknown>,
  extra?: {
    rule?: Record<string, unknown>;
    mode?: 'rule-bound' | 'count-only';
  },
): Record<string, unknown> {
  return {
    mode: extra?.mode ?? 'count-only',
    ...(extra?.rule ? { rule: extra.rule } : {}),
    paper: {
      exam: {
        groupId: 'gate',
        groupLabel: 'GATE',
        examKey: 'gate-cs',
        examName: 'GATE CS',
      },
      sourcePaper: {
        sourcePaperId: 'gate-cs-2025-s1',
        setSlug: '2025-set-1',
        title: 'GATE CS 2025 Set 1',
        examCycleYear: 2025,
        stageId: 'paper-1',
        stageLabel: 'Paper 1',
        paperTypeId: 'set-1',
        paperTypeLabel: 'Set 1',
        sittingDate: null,
        shift: null,
        verificationStatus: 'verified',
      },
      questionIds: ['q-1'],
      questions: [
        {
          id: 'q-1',
          sourcePaperId: 'gate-cs-2025-s1',
          sourceQuestionNumber: 1,
          sectionId: 'cs',
          topicId: 'algorithms',
          language: 'en',
          prompt: 'Compute the minimum number of comparisons.',
          options: [],
          answerSource: 'official_final',
          explanation: 'Exact integer answer.',
          questionType: 'nat',
          natMin: 4,
          natMax: 4,
          ...questionOverride,
        },
      ],
    },
  };
}

test('validateCuratedPaperImportPayload accepts valid NAT bounds (exact, range, zero, negative)', () => {
  for (const bounds of [
    { natMin: 4, natMax: 4 },
    { natMin: -12.5, natMax: -12.3 },
    { natMin: 0, natMax: 0 },
    { natMin: -2.5, natMax: 2.5, answerMatchMode: 'exact' },
  ]) {
    const validated = validateCuratedPaperImportPayload(makeRawPayload(bounds));
    assert.equal(validated.paper.questions[0].questionType, 'nat');
    assert.equal(validated.paper.questions[0].natMin, bounds.natMin);
    assert.equal(validated.paper.questions[0].natMax, bounds.natMax);
  }
});

test('validateCuratedPaperImportPayload rejects invalid NAT payloads', () => {
  const invalidCases: Record<string, unknown>[] = [
    { options: [{ id: 'a', text: '4' }] },
    { correctOptionId: '' },
    { correctOptionId: '4' },
    { correctOptionIds: [] },
    { correctOptionIds: ['4'] },
    { answerMatchMode: 'any' },
    { natMin: undefined },
    { natMax: undefined },
    { natMin: null },
    { natMax: null },
    { natMin: Number.NaN },
    { natMax: Number.POSITIVE_INFINITY },
    { natMin: Number.NEGATIVE_INFINITY },
    { natMin: 5, natMax: 4 },
    { natMin: '4' },
    { natMax: '4' },
  ];

  for (const override of invalidCases) {
    assert.throws(
      () => validateCuratedPaperImportPayload(makeRawPayload(override)),
      MockTestImportValidationError,
    );
  }
});

test('validateCuratedPaperImportPayload rejects numeric NAT bounds on non-NAT questions', () => {
  const mcqBase = {
    questionType: undefined,
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    correctOptionId: 'a',
    natMin: undefined,
    natMax: undefined,
  };

  assert.doesNotThrow(() =>
    validateCuratedPaperImportPayload(makeRawPayload(mcqBase)),
  );
  assert.doesNotThrow(() =>
    validateCuratedPaperImportPayload(
      makeRawPayload({ ...mcqBase, natMin: null, natMax: null }),
    ),
  );

  for (const override of [
    { ...mcqBase, natMin: 0 },
    { ...mcqBase, natMax: 1 },
    { ...mcqBase, questionType: 'single-choice', natMin: 2, natMax: 3 },
    {
      ...mcqBase,
      questionType: 'multi-select',
      correctOptionId: undefined,
      correctOptionIds: ['a', 'b'],
      natMin: 0,
    },
  ]) {
    assert.throws(
      () => validateCuratedPaperImportPayload(makeRawPayload(override)),
      MockTestImportValidationError,
    );
  }
});

test('validateCuratedPaperImportPayload validates questionType values and MSQ/OR-MCQ combinations', () => {
  const mcqOptions = [
    { id: 'a', text: 'A' },
    { id: 'b', text: 'B' },
  ];

  for (const badType of ['essay', '', null, 42]) {
    assert.throws(
      () =>
        validateCuratedPaperImportPayload(
          makeRawPayload({
            questionType: badType,
            options: mcqOptions,
            correctOptionId: 'a',
            natMin: undefined,
            natMax: undefined,
          }),
        ),
      MockTestImportValidationError,
    );
  }

  // multi-select cannot use answerMatchMode: 'any'
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(
        makeRawPayload({
          questionType: 'multi-select',
          answerMatchMode: 'any',
          options: mcqOptions,
          correctOptionIds: ['a', 'b'],
          natMin: undefined,
          natMax: undefined,
        }),
      ),
    MockTestImportValidationError,
  );

  // multi-select requires non-empty correctOptionIds and no correctOptionId
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(
        makeRawPayload({
          questionType: 'multi-select',
          options: mcqOptions,
          correctOptionId: 'a',
          natMin: undefined,
          natMax: undefined,
        }),
      ),
    MockTestImportValidationError,
  );
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(
        makeRawPayload({
          questionType: 'multi-select',
          options: mcqOptions,
          correctOptionIds: [],
          natMin: undefined,
          natMax: undefined,
        }),
      ),
    MockTestImportValidationError,
  );

  // single-choice with answerMatchMode: 'any' is valid
  assert.doesNotThrow(() =>
    validateCuratedPaperImportPayload(
      makeRawPayload({
        questionType: 'single-choice',
        answerMatchMode: 'any',
        options: mcqOptions,
        correctOptionIds: ['a', 'b'],
        natMin: undefined,
        natMax: undefined,
      }),
    ),
  );
});

test('validateCuratedPaperImportPayload validates rule.natIncorrectPenaltyScaled', () => {
  assert.doesNotThrow(() =>
    validateCuratedPaperImportPayload(
      makeRawPayload({}, { mode: 'rule-bound', rule: makeRule() }),
    ),
  );
  assert.doesNotThrow(() =>
    validateCuratedPaperImportPayload(
      makeRawPayload(
        {},
        {
          mode: 'rule-bound',
          rule: makeRule({ natIncorrectPenaltyScaled: 2 }),
        },
      ),
    ),
  );

  for (const badPenalty of [-1, 0.5, Number.NaN, '0', null]) {
    assert.throws(
      () =>
        validateCuratedPaperImportPayload(
          makeRawPayload(
            {},
            {
              mode: 'rule-bound',
              rule: makeRule({ natIncorrectPenaltyScaled: badPenalty }),
            },
          ),
        ),
      MockTestImportValidationError,
    );
  }
});

test('importCuratedPaperPayload upserts NAT sentinel fields and clears bounds when flipped to MCQ', async () => {
  const { db, questionUpserts } = createFakeDb();

  const natPayload = validateCuratedPaperImportPayload(
    makeRawPayload({ natMin: 3.14, natMax: 3.15 }),
  );
  await importCuratedPaperPayload(db, natPayload);

  assert.equal(questionUpserts.length, 1);
  for (const side of [questionUpserts[0].create, questionUpserts[0].update]) {
    assert.equal(side.questionType, 'nat');
    assert.equal(side.natMin, 3.14);
    assert.equal(side.natMax, 3.15);
    assert.deepEqual(side.options, []);
    assert.equal(side.correctOptionId, '');
    assert.deepEqual(side.correctOptionIds, []);
    assert.equal(side.answerMatchMode, 'exact');
  }

  // Flip same question ID from NAT to single-choice MCQ
  const mcqPayload = validateCuratedPaperImportPayload(
    makeRawPayload({
      questionType: undefined,
      natMin: undefined,
      natMax: undefined,
      options: [
        { id: 'a', text: '3.14' },
        { id: 'b', text: '2.71' },
      ],
      correctOptionId: 'a',
    }),
  );
  await importCuratedPaperPayload(db, mcqPayload);

  assert.equal(questionUpserts.length, 2);
  for (const side of [questionUpserts[1].create, questionUpserts[1].update]) {
    assert.equal(side.questionType, 'single-choice');
    assert.equal(side.natMin, null);
    assert.equal(side.natMax, null);
    assert.equal(side.correctOptionId, 'a');
    assert.deepEqual(side.correctOptionIds, []);
    assert.equal(side.answerMatchMode, 'exact');
    assert.deepEqual(side.options, [
      { id: 'a', text: '3.14' },
      { id: 'b', text: '2.71' },
    ]);
  }
});

test('import rejects non-text explanations before cleaning', () => {
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(makeRawPayload({ explanation: 42 })),
    MockTestImportValidationError,
  );
});

test('import cleans prose for both new and existing questions', async () => {
  const { db, questionUpserts } = createFakeDb();
  const payload = validateCuratedPaperImportPayload(
    makeRawPayload({
      questionType: undefined,
      natMin: undefined,
      natMax: undefined,
      prompt:
        'Which OSI layer is responsible for managing the communication between computers in the network ?',
      options: [
        { id: 'a', text: 'Both I and II are possible effects .' },
        { id: 'b', text: '121 : 225' },
      ],
      correctOptionId: 'a',
      explanation:
        'The second statement is sufficient to answer the question while the first\nstatement is not.',
    }),
  );
  await importCuratedPaperPayload(db, payload);
  const { create, update } = questionUpserts[0];
  for (const side of [create, update]) {
    assert.equal(
      side.prompt,
      'Which OSI layer is responsible for managing the communication between computers in the network?',
    );
    assert.deepEqual(side.options, [
      { id: 'a', text: 'Both I and II are possible effects.' },
      { id: 'b', text: '121 : 225' },
    ]);
    assert.equal(
      side.explanation,
      'The second statement is sufficient to answer the question while the first statement is not.',
    );
  }
});

test('importCuratedPaperPayload derives canonical questionType for MSQ and OR-MCQ', async () => {
  const { db, questionUpserts } = createFakeDb();

  const msqPayload = validateCuratedPaperImportPayload(
    makeRawPayload({
      questionType: undefined,
      natMin: undefined,
      natMax: undefined,
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correctOptionIds: ['a', 'b'],
    }),
  );
  await importCuratedPaperPayload(db, msqPayload);
  assert.equal(questionUpserts[0].create.questionType, 'multi-select');
  assert.equal(questionUpserts[0].update.questionType, 'multi-select');
  assert.equal(questionUpserts[0].create.natMin, null);
  assert.equal(questionUpserts[0].create.natMax, null);

  const orPayload = validateCuratedPaperImportPayload(
    makeRawPayload({
      questionType: undefined,
      answerMatchMode: 'any',
      natMin: undefined,
      natMax: undefined,
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correctOptionIds: ['a', 'b'],
    }),
  );
  await importCuratedPaperPayload(db, orPayload);
  assert.equal(questionUpserts[1].create.questionType, 'single-choice');
  assert.equal(questionUpserts[1].update.questionType, 'single-choice');
  assert.equal(questionUpserts[1].create.answerMatchMode, 'any');
});

test('ensureExamRule rejects mutated natIncorrectPenaltyScaled on existing rule ID', async () => {
  const originalRule = makeRule({ natIncorrectPenaltyScaled: 0 });
  const { db } = createFakeDb({
    existingRule: { id: originalRule.id, config: originalRule },
  });

  const mutatedPayload = validateCuratedPaperImportPayload(
    makeRawPayload(
      {},
      {
        mode: 'rule-bound',
        rule: makeRule({ natIncorrectPenaltyScaled: 1 }),
      },
    ),
  );
  await assert.rejects(
    () => importCuratedPaperPayload(db, mutatedPayload),
    (error: unknown) =>
      error instanceof MockTestImportValidationError &&
      /immutable/i.test(error.message),
  );

  // Also reject adding natIncorrectPenaltyScaled to a stored rule that lacked it
  const withoutNat = makeRule();
  delete withoutNat.natIncorrectPenaltyScaled;
  const { db: dbWithoutNat } = createFakeDb({
    existingRule: { id: withoutNat.id, config: withoutNat },
  });
  await assert.rejects(
    () => importCuratedPaperPayload(dbWithoutNat, mutatedPayload),
    (error: unknown) =>
      error instanceof MockTestImportValidationError &&
      /immutable/i.test(error.message),
  );
});

test('ensureExamRule accepts a stored weighted rule that predates totalQuestions', async () => {
  const stored = makeRule({ natIncorrectPenaltyScaled: 0 });
  const { db } = createFakeDb({
    existingRule: { id: stored.id, config: stored },
  });
  const payload = validateCuratedPaperImportPayload(
    makeRawPayload(
      {},
      { mode: 'rule-bound', rule: { ...stored, totalQuestions: 65 } },
    ),
  );
  await importCuratedPaperPayload(db, payload);
});

test('importCuratedPaperPayload rejects negative or float natIncorrectPenaltyScaled on rule config', async () => {
  for (const badPenalty of [-1, 0.25]) {
    const { db } = createFakeDb();
    const payload = makeRawPayload(
      {},
      {
        mode: 'rule-bound',
        rule: makeRule({ natIncorrectPenaltyScaled: badPenalty }),
      },
    ) as unknown as CuratedPaperImportPayload;

    await assert.rejects(
      () => importCuratedPaperPayload(db, payload),
      (error: unknown) =>
        error instanceof MockTestImportValidationError &&
        /NAT incorrect penalty/i.test(error.message),
    );
  }
});

test('importCuratedPaperPayload validates NAT rules directly even without validateCuratedPaperImportPayload', async () => {
  const { db } = createFakeDb();
  const badDirectPayload = makeRawPayload({
    natMin: 10,
    natMax: 5,
  }) as unknown as CuratedPaperImportPayload;

  await assert.rejects(
    () => importCuratedPaperPayload(db, badDirectPayload),
    /finite natMin <= natMax/i,
  );

  const badTypePayload = makeRawPayload({
    questionType: 'essay',
  }) as unknown as CuratedPaperImportPayload;
  await assert.rejects(
    () => importCuratedPaperPayload(db, badTypePayload),
    /invalid questionType/i,
  );
});

test('importCuratedPaperPayload rejects a prompt that is only a PDF label', async () => {
  const { db } = createFakeDb();
  const payload = makeRawPayload({
    prompt: 'SubQuestion No : 30',
  }) as unknown as CuratedPaperImportPayload;

  await assert.rejects(
    () => importCuratedPaperPayload(db, payload),
    /no text left after cleaning/i,
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '../generated/prisma/index.js';
import {
  MockTestValidationError,
  type StoredQuestionRecord,
} from '../src/lib/mock-tests.js';
import {
  MockTestRuleRegistry,
  defaultMockTestRuleRegistry,
  scoreQuestionsWithRule,
  type ExamRuleVersion,
} from '../src/lib/mock-test-rules.js';
import {
  MockTestImportValidationError,
  curatedPaperImportPayload,
  importCuratedPaperPayload,
  loadCuratedPaperFixtures,
  loadVerifiedRulesFromDisk,
  ruleForPaper,
  importMockTestPapers,
  type CuratedPaperFixture,
  type RawExamRuleJson,
} from '../src/lib/mock-test-importer.js';
import {
  formatRuleMarkingLabel,
  formatRulePreviewNote,
} from '../src/lib/mock-test-db-attempts.js';
import { noExamRows } from './no-exam-rows.js';

function makeMcqQuestion(
  sourceQuestionNumber: number,
  sectionId: string,
  overrides?: Partial<StoredQuestionRecord>,
): StoredQuestionRecord {
  return {
    id: `gate-ee-2020-q${sourceQuestionNumber}`,
    sourcePaperId: 'gate-ee-2020',
    sourceQuestionNumber,
    sectionId,
    topicId: null,
    language: 'en',
    prompt: `Question ${sourceQuestionNumber}`,
    options: [
      { id: 'a', text: 'Option A' },
      { id: 'b', text: 'Option B' },
      { id: 'c', text: 'Option C' },
      { id: 'd', text: 'Option D' },
    ],
    correctOptionId: 'a',
    answerSource: 'official_final',
    explanation: null,
    ...overrides,
  };
}

function makeNatQuestion(
  sourceQuestionNumber: number,
  sectionId: string,
): StoredQuestionRecord {
  return {
    id: `gate-ee-2020-q${sourceQuestionNumber}`,
    sourcePaperId: 'gate-ee-2020',
    sourceQuestionNumber,
    sectionId,
    topicId: null,
    language: 'en',
    questionType: 'nat',
    natMin: 9.9,
    natMax: 10.1,
    prompt: `NAT Question ${sourceQuestionNumber}`,
    options: [],
    correctOptionId: '__nat__',
    answerSource: 'official_final',
    explanation: null,
  };
}

function makeBaseRangeRule(
  overrides?: Partial<ExamRuleVersion>,
): ExamRuleVersion {
  return {
    id: 'test-range-rule',
    examKey: 'gate-ee',
    stageId: 'gate-ee',
    paperTypeId: 'official',
    version: '2025.1',
    coveredCycles: [2020],
    verificationStatus: 'verified',
    sourceUrl: 'https://gate2025.iitr.ac.in/',
    sourceReference: 'GATE 2025',
    overallDurationSeconds: 10800,
    sections: [
      {
        sectionId: 'general-aptitude',
        label: 'General Aptitude',
        questionQuota: 10,
        qualifyingOnly: false,
        durationSeconds: null,
        allowRevisit: true,
      },
    ],
    markingScale: 3,
    correctAwardScaled: 3,
    incorrectPenaltyScaled: 1,
    blankAwardScaled: 0,
    natIncorrectPenaltyScaled: 0,
    multiSelectIncorrectPenaltyScaled: 0,
    questionWeightRanges: [
      { minQuestionNumber: 1, maxQuestionNumber: 5, weight: 1 },
      { minQuestionNumber: 6, maxQuestionNumber: 10, weight: 2 },
    ],
    ...overrides,
  };
}

function createFakeImporterDb(): {
  db: PrismaClient;
  setUpserts: Array<{ where: { id: string }; create: Record<string, unknown> }>;
} {
  const storedRules = new Map<
    string,
    { id: string; examKey: string; config: unknown }
  >();
  const setUpserts: Array<{
    where: { id: string };
    create: Record<string, unknown>;
  }> = [];

  const tx = {
    examRuleVersion: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        storedRules.get(where.id) ?? null,
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        storedRules.set(String(data.id), {
          id: String(data.id),
          examKey: String(data.examKey),
          config: data.config,
        });
        return data;
      },
    },
    mockQuestion: {
      upsert: async ({ create }: { create: Record<string, unknown> }) => create,
    },
    mockTestExam: noExamRows,
    mockTestSet: {
      upsert: async (call: {
        where: { id: string };
        create: Record<string, unknown>;
      }) => {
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

  return { db: db as unknown as PrismaClient, setUpserts };
}

test('questionWeightRanges validation rejects invalid configurations', () => {
  const invalidCases: Array<{ label: string; rule: ExamRuleVersion }> = [
    {
      label: 'both questionWeights and questionWeightRanges',
      rule: makeBaseRangeRule({
        questionWeights: { 'gate-ee-2020-q1': 1 },
      }),
    },
    {
      label: 'empty questionWeightRanges',
      rule: makeBaseRangeRule({ questionWeightRanges: [] }),
    },
    {
      label: 'minQuestionNumber > maxQuestionNumber',
      rule: makeBaseRangeRule({
        questionWeightRanges: [
          { minQuestionNumber: 6, maxQuestionNumber: 5, weight: 1 },
        ],
      }),
    },
    {
      label: 'overlapping ranges',
      rule: makeBaseRangeRule({
        questionWeightRanges: [
          { minQuestionNumber: 1, maxQuestionNumber: 5, weight: 1 },
          { minQuestionNumber: 5, maxQuestionNumber: 10, weight: 2 },
        ],
      }),
    },
    {
      label: 'weight < 1',
      rule: makeBaseRangeRule({
        questionWeightRanges: [
          { minQuestionNumber: 1, maxQuestionNumber: 5, weight: 0 },
        ],
      }),
    },
  ];

  for (const { label, rule } of invalidCases) {
    const registry = new MockTestRuleRegistry();
    assert.throws(
      () => registry.register(rule),
      MockTestValidationError,
      `register should reject ${label}`,
    );
    assert.throws(
      () =>
        scoreQuestionsWithRule(
          [makeMcqQuestion(1, 'general-aptitude')],
          {},
          rule,
        ),
      MockTestValidationError,
      `scoreQuestionsWithRule should reject ${label}`,
    );
  }

  const validRule = makeBaseRangeRule();
  assert.throws(
    () =>
      scoreQuestionsWithRule(
        [makeMcqQuestion(66, 'electrical-engineering')],
        {},
        validRule,
      ),
    MockTestValidationError,
    'should reject out-of-range sourceQuestionNumber',
  );
  assert.throws(
    () =>
      scoreQuestionsWithRule(
        [
          {
            ...makeMcqQuestion(1, 'general-aptitude'),
            sourceQuestionNumber: undefined as unknown as number,
          },
        ],
        {},
        validRule,
      ),
    MockTestValidationError,
    'should reject missing sourceQuestionNumber',
  );
});

test('gate-ee-latest-v1 scores 61 live GATE EE 2020 questions and all question types accurately', () => {
  const rule = defaultMockTestRuleRegistry.getById('gate-ee-latest-v1');
  assert.ok(rule, 'gate-ee-latest-v1 should be registered');
  assert.equal(rule.overallDurationSeconds, 10800);
  assert.deepEqual(rule.coveredCycles, [2020]);

  const mtaNumbers = new Set([22, 52, 58, 63]);
  const subjectSections = [
    'control-systems',
    'power-systems',
    'electrical-machines',
    'power-electronics',
    'signals-and-systems',
    'electric-circuits',
  ];

  const questions: StoredQuestionRecord[] = [];
  for (let n = 1; n <= 65; n += 1) {
    if (mtaNumbers.has(n)) continue;
    const sectionId =
      n <= 10
        ? 'general-aptitude'
        : subjectSections[n % subjectSections.length]!;
    if (n === 11) {
      // OR-MCQ Q11: any of ['a', 'd'] is valid, wrong choice must incur -1/3
      questions.push(
        makeMcqQuestion(n, sectionId, {
          questionType: 'mcq',
          correctOptionId: 'a',
          correctOptionIds: ['a', 'd'],
          answerMatchMode: 'any',
        }),
      );
    } else if (n === 12) {
      // 1-mark NAT
      questions.push(makeNatQuestion(n, sectionId));
    } else if (n === 36) {
      // 2-mark NAT
      questions.push(makeNatQuestion(n, sectionId));
    } else if (n === 37) {
      // 2-mark MSQ
      questions.push(
        makeMcqQuestion(n, sectionId, {
          questionType: 'msq',
          correctOptionId: 'a',
          correctOptionIds: ['a', 'c'],
          answerMatchMode: 'all',
        }),
      );
    } else {
      questions.push(makeMcqQuestion(n, sectionId));
    }
  }

  assert.equal(questions.length, 61);

  // Full blank run checks maxMarksScaled = 93 * 3 = 279
  const blankRun = scoreQuestionsWithRule(questions, {}, rule);
  assert.equal(blankRun.maxMarksScaled, 279);
  assert.equal(blankRun.overallMarksScaled, 0);

  // Check each marking case:
  // q1 (1-mark MCQ correct): +3
  // q2 (1-mark MCQ wrong): -1
  // q6 (2-mark MCQ correct): +6
  // q7 (2-mark MCQ wrong): -2
  // q11 (1-mark OR-MCQ correct with 'd'): +3
  // q12 (1-mark NAT wrong): 0
  // q36 (2-mark NAT correct): +6
  // q37 (2-mark MSQ wrong): 0
  const mixed = scoreQuestionsWithRule(
    questions,
    {
      'gate-ee-2020-q1': 'a',
      'gate-ee-2020-q2': 'b',
      'gate-ee-2020-q6': 'a',
      'gate-ee-2020-q7': 'b',
      'gate-ee-2020-q11': 'd',
      'gate-ee-2020-q12': '99',
      'gate-ee-2020-q36': '10.0',
      'gate-ee-2020-q37': ['a'],
    },
    rule,
  );
  const byId = new Map(mixed.review.map((r) => [r.id, r]));
  assert.equal(byId.get('gate-ee-2020-q1')?.marksScaled, 3);
  assert.equal(byId.get('gate-ee-2020-q2')?.marksScaled, -1);
  assert.equal(byId.get('gate-ee-2020-q6')?.marksScaled, 6);
  assert.equal(byId.get('gate-ee-2020-q7')?.marksScaled, -2);
  assert.equal(byId.get('gate-ee-2020-q11')?.marksScaled, 3);
  assert.equal(byId.get('gate-ee-2020-q12')?.marksScaled, 0);
  assert.equal(byId.get('gate-ee-2020-q36')?.marksScaled, 6);
  assert.equal(byId.get('gate-ee-2020-q37')?.marksScaled, 0);
  assert.equal(mixed.overallMarksScaled, 15);

  // Wrong OR-MCQ Q11 must deduct -1 (-1/3 mark), NOT 0
  const wrongOrMcq = scoreQuestionsWithRule(
    questions,
    { 'gate-ee-2020-q11': 'b' },
    rule,
  );
  const wrongQ11 = wrongOrMcq.review.find((r) => r.id === 'gate-ee-2020-q11');
  assert.equal(wrongQ11?.status, 'incorrect');
  assert.equal(wrongQ11?.marksScaled, -1);
});

test('formatRuleMarkingLabel and formatRulePreviewNote describe 1/2-mark scheme and 0 penalty for NAT/MSQ', () => {
  const rule = defaultMockTestRuleRegistry.getById('gate-ee-latest-v1');
  assert.ok(rule);

  const label = formatRuleMarkingLabel(rule);
  assert.ok(label);
  assert.match(label, /1\/2-mark/);
  assert.match(label, /0 penalty for NAT\/MSQ/);

  const note = formatRulePreviewNote(rule);
  assert.match(note, /1\/2-mark/);
  assert.match(note, /0 negative marking for NAT\/MSQ/);
});

test('the official paper type binds 2020 but excludes the 2023 EE rule', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-ee-import-'));
  try {
    const makeFixture = (year: number): CuratedPaperFixture => ({
      exam: {
        groupId: 'gate',
        groupLabel: 'GATE',
        examKey: 'gate-ee',
        examName: 'GATE Electrical (EE)',
      },
      sourcePaper: {
        sourcePaperId: `gate-ee-${year}`,
        setSlug: String(year),
        title: `GATE EE ${year}`,
        examCycleYear: year,
        stageId: 'gate-ee',
        stageLabel: 'GATE EE',
        paperTypeId: 'official',
        paperTypeLabel: 'Official',
        sittingDate: `${year}-02-08`,
        shift: '09:30-12:30',
        verificationStatus: 'verified',
      },
      questionIds: [`gate-ee-${year}-q1`],
      questions: [
        {
          id: `gate-ee-${year}-q1`,
          sourcePaperId: `gate-ee-${year}`,
          sourceQuestionNumber: 1,
          sectionId: 'general-aptitude',
          language: 'en',
          prompt: `Q1 ${year}`,
          options: [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
            { id: 'c', text: 'C' },
            { id: 'd', text: 'D' },
          ],
          correctOptionId: 'a',
          answerSource: 'official_final',
          explanation: 'Official key',
        },
      ],
    });

    fs.writeFileSync(
      path.join(tmpDir, 'gate-ee-2020.json'),
      JSON.stringify(makeFixture(2020)),
    );
    fs.writeFileSync(
      path.join(tmpDir, 'gate-ee-2023.json'),
      JSON.stringify(makeFixture(2023)),
    );

    const { db, setUpserts } = createFakeImporterDb();
    await importMockTestPapers(db, {
      papersDir: tmpDir,
      paperIds: ['gate-ee-2020', 'gate-ee-2023'],
    });

    assert.equal(setUpserts.length, 2);
    const set2020 = setUpserts.find((s) => s.where.id === 'gate-ee:2020');
    const set2023 = setUpserts.find((s) => s.where.id === 'gate-ee:2023');
    assert.equal(set2020?.create.ruleVersionId, 'gate-ee-latest-v1');
    assert.equal(set2020?.create.isCountOnly, false);
    assert.equal(set2023?.create.ruleVersionId, null);
    assert.equal(set2023?.create.isCountOnly, true);

    const ruleJson = JSON.parse(
      fs.readFileSync(
        path.resolve('content/mock-tests/rules/gate-ee-latest-v1.json'),
        'utf8',
      ),
    ) as RawExamRuleJson;
    await assert.rejects(
      () =>
        importCuratedPaperPayload(db, {
          rule: ruleJson,
          paper: makeFixture(2023),
          mode: 'rule-bound',
          ruleVersionId: 'gate-ee-latest-v1',
        }),
      MockTestImportValidationError,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('gate-ee-latest-v1 does not auto-bind legacy gate-ee-2020 fixture (paperTypeId "ee") and keeps non-weighted EPFO binding intact', async () => {
  const { db, setUpserts } = createFakeImporterDb();
  await importMockTestPapers(db, {
    paperIds: ['gate-ee-2020', 'upsc-epfo-2023-eo-ao'],
  });

  const gateLegacySet = setUpserts.find((s) => s.where.id === 'gate-ee:2020');
  assert.ok(gateLegacySet, 'legacy gate-ee-2020 fixture should import');
  assert.equal(gateLegacySet.create.ruleVersionId, null);
  assert.equal(gateLegacySet.create.isCountOnly, true);

  const epfo2023Set = setUpserts.find(
    (s) => s.where.id === 'upsc-epfo:2023-eo-ao',
  );
  assert.ok(epfo2023Set, 'upsc-epfo-2023-eo-ao fixture should import');
  assert.equal(epfo2023Set.create.ruleVersionId, 'upsc-epfo-rt-2023-v1');
  assert.equal(epfo2023Set.create.isCountOnly, false);
});

test('GATE EE binds each official paper to its year and keeps derived answers untimed', () => {
  const rules = loadVerifiedRulesFromDisk().reverse();
  const papers = loadCuratedPaperFixtures().filter(
    (f) => f.exam.examKey === 'gate-ee' && f.sourcePaper.examCycleYear >= 2023,
  );
  assert.equal(papers.length, 4);
  for (const paper of papers) {
    const year = paper.sourcePaper.examCycleYear;
    const rule = ruleForPaper(rules, paper);
    assert.ok(rule);
    assert.equal(rule?.id, `gate-ee-${year}-v1`);
    const payload = curatedPaperImportPayload(rule, paper);
    if (year === 2026) {
      assert.equal(payload.mode, 'count-only');
      continue;
    }
    assert.equal(payload.mode, 'rule-bound');
    assert.equal(payload.ruleVersionId, rule.id);
  }
});

test('a requested rule ID distinguishes revisions of the same sitting', () => {
  const paper = loadCuratedPaperFixtures().find(
    (p) => p.sourcePaper.sourcePaperId === 'gate-ee-2024-v2',
  );
  assert.ok(paper);
  const rule = ruleForPaper(loadVerifiedRulesFromDisk(), paper);
  assert.ok(rule);
  const revised = { ...rule, id: 'gate-ee-2024-v2' };
  assert.equal(ruleForPaper([rule, revised], paper, revised.id), revised);
  assert.equal(ruleForPaper([rule], paper, revised.id), undefined);
  assert.equal(
    ruleForPaper([{ ...rule, coveredCycles: [] }], paper),
    undefined,
  );
});

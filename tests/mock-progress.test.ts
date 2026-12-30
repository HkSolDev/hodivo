import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Fastify from 'fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts';
import type { HistoryScore } from '../src/lib/mock-history';
import { AttemptScore } from '../components/mock-tests/history';
import { sectionAccuracy } from '../src/lib/mock-practice';
import { attemptGrading } from '../src/lib/mock-test-store/grading';
import { registerMockTestRoutes } from '../src/routes/mock-tests';
import { SectionAccuracyList } from '../components/mock-tests/results/section-accuracy';
import { noExamRows } from './no-exam-rows.js';

const maths = { sectionId: 'maths', label: 'Maths', correct: 3, total: 9 };
const gk = { sectionId: 'gk', label: 'GK', correct: 2, total: 10 };

test('summaries combine question counts, retain skips and sort weakest first', () => {
  assert.deepEqual(
    sectionAccuracy([maths, gk, { ...maths, correct: 0, total: 1 }]),
    [gk, { ...maths, total: 10 }],
  );
});

test('history shows weak sections at ten questions and safe practice links', () => {
  const html = renderToStaticMarkup(
    createElement(SectionAccuracyList, {
      examKey: 'demo',
      rows: [gk, maths],
      attemptId: null,
      minimum: 10,
    }),
  );
  assert.match(html, /2 of 10 correct/);
  assert.match(html, /Not enough/i);
  assert.doesNotMatch(html, /3 of 9 correct/);
  assert.match(html, /href="\/mock-tests\/demo\/section-gk"/);
  assert.match(html, /href="\/mock-tests\/demo\/section-maths"/);
});

test('finalizing saves section counts alongside the original review', async () => {
  const input = {
    attemptId: 'a',
    ownerToken: 'user:demo',
    examKey: 'demo',
    setSlug: 'paper',
    answers: {},
  };
  const attempt = {
    ...input,
    id: 'a',
    status: 'in_progress',
    priorAttemptId: null,
    createdAt: new Date(),
    set: { ...input, title: 'Demo' },
    questionSnapshots: [{ id: 'q', sectionId: 'maths', topicId: 'numbers' }],
  };
  let saved;
  const db = {
    mockTestExam: noExamRows,
    examRuleVersion: { findMany: async () => [] },
    mockTestAttempt: {
      findUnique: async () => attempt,
      updateMany: async ({ data }: { data: { result: unknown } }) => {
        saved = data.result;
        return { count: 1 };
      },
    },
    // Saves and submit lock the attempt row first.
    $queryRaw: async () => [{ id: 'locked' }],
    syncOutbox: { create: async () => ({}), findMany: async () => [] },
    $transaction: async (action: (tx: unknown) => Promise<unknown>) =>
      action(db),
  };
  const store = attemptGrading(
    db as unknown as Parameters<typeof attemptGrading>[0],
    Date.now,
  );
  const result = await store.submitAttempt(input);
  assert.ok(result);
  assert.deepEqual(saved, result);
  assert.deepEqual(result.sectionCounts, [{ ...maths, correct: 0, total: 1 }]);
});

test('signed-out history is private and does not query attempts', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const query = t.mock.fn(async () => []);
  const db = {
    $queryRaw: query,
    mockTestAttempt: { findMany: query },
  } as unknown as Parameters<typeof registerMockTestRoutes>[2];
  const auth = {
    api: { getSession: async () => null },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];
  registerMockTestRoutes(app, auth, db, db);
  const response = await app.inject('/api/mock-tests/attempts');
  assert.equal(response.statusCode, 401);
  assert.equal(response.headers['cache-control'], 'private, no-store');
  assert.equal(query.mock.callCount(), 0);
});

test('history keeps saved marks, falls back to counts, and labels elapsed time', () => {
  const score = {
    correct: 18,
    total: 25,
    elapsedSeconds: 125,
    overallMarksScaled: -1,
    maxMarksScaled: 75,
    markingScale: 3,
  };
  const render = (saved: HistoryScore) =>
    renderToStaticMarkup(createElement(AttemptScore, { score: saved }));
  assert.match(render(score), />−⅓ \/ 25 marks<.*>2m</);
  assert.match(
    render({ ...score, overallMarksScaled: null }),
    />18 of 25 correct<.*>2m</,
  );
});

test(
  'owner progress uses the latest 20 eligible finishes per exam, saved and legacy counts, and comparable papers only',
  { skip: !process.env.DATABASE_URL && 'DATABASE_URL required.' },
  async (t) => {
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
    const ownerToken = 'progress-' + crypto.randomUUID();
    const examKey = ownerToken;
    t.after(async () => {
      await db.mockTestSet.deleteMany({
        where: { examKey: { in: [examKey, examKey + '-other'] } },
      });
      await db.examRuleVersion.deleteMany({ where: { examKey } });
      await db.$disconnect();
    });
    const set = { examKey, setSlug: 'paper', title: 'Paper', questionIds: [] };
    const other = { ...set, examKey: examKey + '-other' };
    await db.mockTestSet.createMany({
      data: [
        { ...set, id: examKey },
        { ...other, id: other.examKey },
      ],
    });
    const ruleVersionId = examKey + '-v1';
    await db.examRuleVersion.createMany({
      data: [1, 2].map((version) => ({
        id: examKey + '-v' + version,
        examKey,
        version,
        tierSlug: 'tier',
        paperSlug: 'paper',
        coveredCycles: [],
        officialSources: [],
        config: {},
        verificationStatus: 'verified',
      })),
    });
    const marks = {
      overallMarksScaled: 0,
      maxMarksScaled: 100,
      markingScale: 10,
    };
    const base = {
      ownerToken,
      setId: examKey,
      questionIds: ['q'],
      questionSnapshots: [{ sectionId: 'maths', explanation: 'hidden' }],
      status: 'finalized',
      createdAt: new Date(0),
      finalizedAt: new Date(125000),
    };
    const graded = {
      counts: { correct: 1, incorrect: 0, skipped: 1 },
      ruleLabel: '1',
      ...marks,
      review: [
        {
          sectionId: 'maths',
          sectionLabel: 'Maths',
          status: 'correct',
          explanation: 'hidden',
        },
        { sectionId: 'maths', sectionLabel: 'Maths', status: 'skipped' },
      ],
    };
    const marked = { ...base, ruleVersionId, result: graded };
    await db.mockTestAttempt.createMany({
      data: [
        { ...base, finalizedAt: new Date(1), result: { sectionCounts: [gk] } },
        marked,
        {
          ...marked,
          finalizedAt: new Date(130000),
          result: { ...graded, overallMarksScaled: 10 },
        },
        {
          ...marked,
          ruleVersionId: examKey + '-v2',
          result: { ...graded, sectionCounts: [gk] },
        },
        ...Array.from({ length: 17 }, (_, i) => ({
          ...base,
          finalizedAt: new Date(200000 + i),
          practiceSlug: 'practice',
          result: { sectionCounts: [maths] },
        })),
        { ...marked, priorAttemptId: 'retry' },
        { ...marked, practiceSlug: 'mistakes' },
        { ...marked, ownerToken: ownerToken + '-other' },
        { ...marked, setId: other.examKey },
        ...Array.from({ length: 51 }, () => ({
          ...marked,
          status: 'in_progress',
          updatedAt: new Date(Date.now() + 100000),
        })),
      ],
    });
    const store = createMockTestDbAttemptStore(db);
    const recent = await store.listAttempts(ownerToken);
    assert.equal(recent.length, 50);
    assert.ok(recent.every((a) => a.score === null));
    const progress = await store.getProgress(ownerToken);
    assert.equal(progress.length, 2);
    const exam = progress.find((p) => p.examKey === examKey);
    assert.deepEqual(exam?.sections, [
      gk,
      { ...maths, correct: 53, total: 157 },
    ]);
    assert.deepEqual(exam?.trends, [
      {
        ruleVersionId,
        ruleLabel: '1',
        maxMarksScaled: 100,
        scores: [marks, { ...marks, overallMarksScaled: 10 }],
      },
    ]);
    const otherOwner = ownerToken + '-other';
    assert.deepEqual((await store.getProgress(otherOwner))[0]?.trends, []);
    const history = await store.listAttempts(otherOwner);
    assert.deepEqual(history[0]?.score, {
      ...marks,
      correct: 1,
      total: 2,
      elapsedSeconds: 125,
    });
    assert.doesNotMatch(
      JSON.stringify({ history, progress }),
      /hidden|questionSnapshots|ownerToken|review/,
    );
  },
);

test('history lists thin sections last without reordering results', () => {
  const thin = { sectionId: 'thin', label: 'Thin', correct: 0, total: 9 };
  const order = (minimum?: number) =>
    renderToStaticMarkup(
      createElement(SectionAccuracyList, {
        examKey: 'demo',
        rows: [thin, gk],
        attemptId: null,
        minimum,
      }),
    ).match(/section-(thin|gk)/g);
  assert.deepEqual(order(10), ['section-gk', 'section-thin']);
  assert.deepEqual(order(), ['section-thin', 'section-gk']);
});

test('history shows no elapsed time when it is unknown', () => {
  const html = renderToStaticMarkup(
    createElement(AttemptScore, {
      score: {
        correct: 1,
        total: 2,
        elapsedSeconds: null,
        overallMarksScaled: null,
        maxMarksScaled: null,
        markingScale: null,
      },
    }),
  );
  assert.match(html, /1 of 2 correct/);
  assert.doesNotMatch(html, /\d[hms]<|null/);
});

async function seeded(t: TestContext, config: object = {}) {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  const examKey = 'odd-' + crypto.randomUUID();
  t.after(async () => {
    await db.mockTestSet.deleteMany({ where: { examKey } });
    await db.examRuleVersion.deleteMany({ where: { examKey } });
    await db.$disconnect();
  });
  await db.mockTestSet.create({
    data: {
      id: examKey,
      examKey,
      setSlug: 'paper',
      title: 'Paper',
      questionIds: [],
    },
  });
  await db.examRuleVersion.create({
    data: {
      id: examKey,
      examKey,
      version: 1,
      tierSlug: 'tier',
      paperSlug: 'paper',
      coveredCycles: [],
      officialSources: [],
      config,
      verificationStatus: 'verified',
    },
  });
  const base = {
    ownerToken: examKey,
    setId: examKey,
    questionIds: [],
    questionSnapshots: [],
    status: 'finalized',
    createdAt: new Date(0),
    finalizedAt: new Date(500000),
  };
  return { db, store: createMockTestDbAttemptStore(db), examKey, base };
}

const skip = !process.env.DATABASE_URL && 'DATABASE_URL required.';

test('odd saved results never fail or leak null', { skip }, async (t) => {
  const { db, store, examKey, base } = await seeded(t);
  const counts = { correct: 1, incorrect: 0, skipped: 0 };
  const results = [
    'text',
    [],
    { counts: null, review: null, sectionCounts: null },
    { counts: { correct: 1 } },
    { counts: { ...counts, skipped: 1.5 } },
    { counts: { ...counts, correct: '1' }, review: 'x', sectionCounts: {} },
    { review: [null, 1, 'x'], sectionCounts: 'x' },
    { sectionCounts: [null, 1, { ...gk, total: 'x' }, { ...gk, total: 0 }] },
    {
      counts,
      overallMarksScaled: 1.5,
      maxMarksScaled: null,
      markingScale: 'x',
    },
    { overallMarksScaled: 1, maxMarksScaled: 10, markingScale: 2.5 },
    { overallMarksScaled: 'x', maxMarksScaled: 10, markingScale: 0 },
  ];
  await db.mockTestAttempt.createMany({
    data: results.map((result) => ({
      ...base,
      ruleVersionId: examKey,
      result,
    })),
  });
  const scores = (await store.listAttempts(examKey)).flatMap((a) =>
    a.score ? [a.score] : [],
  );
  assert.deepEqual(scores, [
    {
      correct: 1,
      total: 1,
      elapsedSeconds: 500,
      overallMarksScaled: null,
      maxMarksScaled: null,
      markingScale: null,
    },
  ]);
  const [exam] = await store.getProgress(examKey);
  assert.deepEqual(exam?.sections, []);
  assert.deepEqual(exam?.trends, []);
});

test(
  'trends keep the latest 20 per rule and split different maximums',
  { skip },
  async (t) => {
    const { db, store, examKey, base } = await seeded(t);
    const attempt = (i: number, maxMarksScaled: number | null) => ({
      ...base,
      ruleVersionId: examKey,
      finalizedAt: new Date(i),
      result: { overallMarksScaled: i, maxMarksScaled, markingScale: 1 },
    });
    await db.mockTestAttempt.createMany({
      data: [
        ...Array.from({ length: 22 }, (_, i) => attempt(i, i % 2 ? 100 : 200)),
        attempt(100, null),
      ],
    });
    const [exam] = await store.getProgress(examKey);
    assert.deepEqual(
      exam?.trends.map((trend) => [
        trend.maxMarksScaled,
        trend.scores.map((s) => s.overallMarksScaled),
      ]),
      [
        [200, [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]],
        [100, [3, 5, 7, 9, 11, 13, 15, 17, 19, 21]],
      ],
    );
  },
);

test('elapsed time stops at the session limit', { skip }, async (t) => {
  const { db, store, examKey, base } = await seeded(t, {
    overallDurationSeconds: 300,
  });
  const row = {
    ...base,
    result: { counts: { correct: 0, incorrect: 0, skipped: 1 } },
  };
  const cases = {
    own: { durationSeconds: 60, ruleVersionId: examKey },
    rule: { ruleVersionId: examKey },
    retry: { ruleVersionId: examKey, priorAttemptId: 'prior' },
    untimed: {},
    unfinished: { finalizedAt: null },
  };
  await db.mockTestAttempt.createMany({
    data: Object.entries(cases).map(([name, data]) => ({
      ...row,
      id: examKey + name,
      ...data,
    })),
  });
  assert.deepEqual(
    Object.fromEntries(
      (await store.listAttempts(examKey)).map((a) => [
        a.id.slice(examKey.length),
        a.score?.elapsedSeconds,
      ]),
    ),
    { own: 60, rule: 300, retry: 500, untimed: 500, unfinished: null },
  );
  const types = (await store.listAttempts(examKey)).map((a) => a.typeLabel);
  assert.equal(types.filter((type) => type === 'Retry').length, 1);
  assert.equal(types.filter((type) => type === 'Full paper').length, 4);
});

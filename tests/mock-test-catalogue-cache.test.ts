import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import Fastify from 'fastify';
import { registerMockTestRoutes } from '../src/routes/mock-tests.js';
import {
  fetchMockTestExamPage,
  fetchMockTestSet,
} from '../components/mock-tests/mock-test-data.js';
import {
  createMockTestDbAttemptStore,
  resolveDbSetQuestions,
} from '../src/lib/mock-test-db-attempts.js';
import { parsePaperRevalidationQuery } from '../src/lib/notify-jobs-revalidation.js';
import { registerImportMockTestsRoutes } from '../src/routes/import-mock-tests.js';
import { noExamRows } from './no-exam-rows.js';

function createQueryRecordingPrisma() {
  const calls: {
    mockQuestionFindMany: unknown[];
    mockQuestionCount: unknown[];
  } = {
    mockQuestionFindMany: [],
    mockQuestionCount: [],
  };

  const sets = [
    {
      id: 'ssc-cgl:2024-tier-2-paper-1',
      examKey: 'ssc-cgl',
      setSlug: '2024-tier-2-paper-1',
      title: 'SSC CGL 2024 Tier-II Paper 1',
      questionIds: ['q1', 'q2', 'q3'],
      isCountOnly: true,
      ruleVersionId: null,
      ruleVersion: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    },
    {
      id: 'ssc-cgl:2025-tier-2-paper-1',
      examKey: 'ssc-cgl',
      setSlug: '2025-tier-2-paper-1',
      title: 'SSC CGL 2025 Tier-II Paper 1',
      questionIds: ['q3', 'q4'],
      isCountOnly: true,
      ruleVersionId: null,
      ruleVersion: null,
      createdAt: new Date('2026-01-02T00:00:00Z'),
    },
  ];

  const allQuestions = [
    {
      id: 'q1',
      sourcePaperId: 'p1',
      sourceQuestionNumber: 1,
      section: 'quantitative-aptitude',
      topic: 'algebra',
      language: 'en',
      prompt: 'Secret heavy prompt 1',
      options: [{ id: 'a', text: '1' }],
      correctOptionId: 'a',
      explanation: 'Explanation 1',
      answerSource: 'official_final',
    },
    {
      id: 'q2',
      sourcePaperId: 'p1',
      sourceQuestionNumber: 2,
      section: 'reasoning',
      topic: 'series',
      language: 'en',
      prompt: 'Secret heavy prompt 2',
      options: [{ id: 'b', text: '2' }],
      correctOptionId: 'b',
      explanation: 'Explanation 2',
      answerSource: 'official_final',
    },
    {
      id: 'q3',
      sourcePaperId: 'p1',
      sourceQuestionNumber: 3,
      section: 'quantitative-aptitude',
      topic: 'percentages',
      language: 'en',
      prompt: 'Secret heavy prompt 3',
      options: [{ id: 'c', text: '3' }],
      correctOptionId: 'c',
      explanation: 'Explanation 3',
      answerSource: 'derived',
    },
    {
      id: 'q4',
      sourcePaperId: 'p2',
      sourceQuestionNumber: 1,
      section: 'quantitative-aptitude',
      topic: 'algebra',
      language: 'en',
      prompt: 'Secret heavy prompt 4',
      options: [{ id: 'd', text: '4' }],
      correctOptionId: 'd',
      explanation: 'Explanation 4',
      answerSource: 'derived',
    },
  ];

  const db = {
    mockTestExam: noExamRows,
    examRuleVersion: { findMany: async () => [] },
    mockTestSet: {
      async findMany(args?: { where?: { examKey?: string } }) {
        const examKey = args?.where?.examKey;
        return examKey ? sets.filter((s) => s.examKey === examKey) : sets;
      },
      async findUnique(args: {
        where: { examKey_setSlug: { examKey: string; setSlug: string } };
      }) {
        const { examKey, setSlug } = args.where.examKey_setSlug;
        return (
          sets.find((s) => s.examKey === examKey && s.setSlug === setSlug) ??
          null
        );
      },
    },
    mockQuestion: {
      async count(args: unknown) {
        calls.mockQuestionCount.push(args);
        return allQuestions.length;
      },
      async findMany(args: {
        where?: { id?: { in?: string[] }; section?: string; topic?: string };
        select?: Record<string, boolean>;
      }) {
        calls.mockQuestionFindMany.push(args);
        let filtered = allQuestions.slice();
        const inIds = args?.where?.id?.in;
        if (inIds) {
          const allowed = new Set(inIds);
          filtered = filtered.filter((q) => allowed.has(q.id));
        }
        if (args?.where?.section !== undefined) {
          filtered = filtered.filter((q) => q.section === args.where!.section);
        }
        if (args?.where?.topic !== undefined) {
          filtered = filtered.filter((q) => q.topic === args.where!.topic);
        }
        if (args?.select) {
          return filtered.map((q) => {
            const projected: Record<string, unknown> = {};
            for (const [key, enabled] of Object.entries(args.select!)) {
              if (enabled) {
                projected[key] = (q as Record<string, unknown>)[key];
              }
            }
            return projected;
          });
        }
        return filtered;
      },
    },
  };

  return {
    db: db as unknown as Parameters<typeof createMockTestDbAttemptStore>[0],
    calls,
  };
}

test('the public setup contains only counts and labels for the selected pool', async (t) => {
  const { db, calls } = createQueryRecordingPrisma();
  const app = Fastify();
  t.after(() => app.close());
  registerMockTestRoutes(app, null, db, db);
  const response = await app.inject(
    '/api/mock-tests/ssc-cgl/section-quantitative-aptitude',
  );
  assert.equal(response.statusCode, 200);
  assert.doesNotMatch(
    response.body,
    /"questions"|"prompt"|"options"|"correctOptionId"|"explanation"|"q1"/,
  );
  const summary = response.json();
  assert.equal(summary.questionCount, 3);
  assert.deepEqual(summary.sections, [
    {
      sectionId: 'quantitative-aptitude',
      label: 'Quantitative Aptitude',
      setSlug: 'section-quantitative-aptitude',
      questionCount: 3,
    },
  ]);
  assert.deepEqual(summary.topicLabels, ['Algebra', 'Percentages']);
  assert.deepEqual(calls.mockQuestionFindMany, [
    {
      where: {
        id: { in: ['q1', 'q2', 'q3', 'q4'] },
        section: 'quantitative-aptitude',
      },
      select: { id: true, sourcePaperId: true, section: true, topic: true },
    },
  ]);
});

test('only public successes can be cached, including when auth is unavailable', async (t) => {
  const { db } = createQueryRecordingPrisma();
  const app = Fastify();
  t.after(() => app.close());
  registerMockTestRoutes(app, null, db, db);
  for (const path of ['', '/ssc-cgl', '/ssc-cgl/2024-tier-2-paper-1']) {
    const response = await app.inject('/api/mock-tests' + path);
    assert.equal(response.statusCode, 200);
    assert.match(
      response.headers['cache-control'] ?? '',
      /^public, max-age=60$/,
    );
  }
  for (const [path, code] of [
    ['/missing', 404],
    ['/attempts', 503],
    ['/ssc-cgl/test/attempt', 503],
  ] as const) {
    const response = await app.inject('/api/mock-tests' + path);
    assert.equal(response.statusCode, code);
    assert.match(response.headers['cache-control'] ?? '', /no-store/);
  }
});

test('the setup fetch revalidates public data after a minute without forwarding cookies', async (t) => {
  const calls: unknown[] = [];
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      calls.push(init);
      return Response.json({ questionCount: 5, sections: [], topicLabels: [] });
    },
  );
  const { set } = await fetchMockTestSet('ssc-cgl', 'practice');
  assert.equal(set?.questionCount, 5);
  await fetchMockTestExamPage('ssc-cgl');
  assert.deepEqual(calls, [
    { next: { revalidate: 60, tags: ['mock-sets:all', 'mock-sets:ssc-cgl'] } },
    {
      next: { revalidate: 21600, tags: ['mock-sets:all', 'mock-sets:ssc-cgl'] },
    },
  ]);
  const route = fs.readFileSync(
    path.join(process.cwd(), 'app/api/revalidate-jobs/route.ts'),
    'utf8',
  );
  assert.match(
    route,
    /if \(scope === 'mock-tests'\)\s*\{[\s\S]*?revalidateTag\(\s*examKey \? mockTestSetsTag\(examKey\) : ALL_MOCK_TEST_SETS_TAG,\s*\{ expire: 0 \},?\s*\)/,
  );
});

test('getExamPage selects only id, paper id, section, and topic (omitting heavy prompt/options/explanation)', async () => {
  const { db, calls } = createQueryRecordingPrisma();
  const store = createMockTestDbAttemptStore(db);

  const page = await store.getExamPage('ssc-cgl');
  assert.ok(page);
  assert.equal(page.totalQuestions, 4);
  assert.equal(calls.mockQuestionFindMany.length, 1);

  const queryArgs = calls.mockQuestionFindMany[0] as {
    select?: Record<string, boolean>;
  };
  assert.deepEqual(queryArgs.select, {
    id: true,
    sourcePaperId: true,
    section: true,
    topic: true,
  });

  const qa = page.sections.find((s) => s.sectionId === 'quantitative-aptitude');
  assert.equal(qa?.questionCount, 3);
  const algebra = page.topics.find((t) => t.topicId === 'algebra');
  assert.equal(algebra?.questionCount, 2);
});

test('resolveDbSetQuestions filters section and topic in the database query and matches examPage counts', async () => {
  const { db, calls } = createQueryRecordingPrisma();

  const sectionResolved = await resolveDbSetQuestions(
    db,
    'ssc-cgl',
    'section-quantitative-aptitude',
  );
  assert.ok(sectionResolved);
  assert.deepEqual(
    sectionResolved.questions.map((q) => q.id),
    ['q1', 'q3', 'q4'],
  );
  const sectionQuery = calls.mockQuestionFindMany[0] as {
    where?: { section?: string; topic?: string };
  };
  assert.equal(sectionQuery.where?.section, 'quantitative-aptitude');
  assert.equal(sectionQuery.where?.topic, undefined);

  calls.mockQuestionFindMany.length = 0;
  const topicResolved = await resolveDbSetQuestions(
    db,
    'ssc-cgl',
    'topic-quantitative-aptitude--algebra',
  );
  assert.ok(topicResolved);
  assert.deepEqual(
    topicResolved.questions.map((q) => q.id),
    ['q1', 'q4'],
  );
  const topicQuery = calls.mockQuestionFindMany[0] as {
    where?: { section?: string; topic?: string };
  };
  assert.equal(topicQuery.where?.section, 'quantitative-aptitude');
  assert.equal(topicQuery.where?.topic, 'algebra');
});

test('getCatalogue avoids per-exam mockQuestion.count loops and selects only question ids', async () => {
  const { db, calls } = createQueryRecordingPrisma();
  const store = createMockTestDbAttemptStore(db);

  const catalogue = await store.getCatalogue();
  assert.equal(catalogue.length, 1);
  assert.equal(catalogue[0]?.questionCount, 4);
  assert.equal(calls.mockQuestionCount.length, 0);
  assert.equal(calls.mockQuestionFindMany.length, 1);
  assert.deepEqual(
    (calls.mockQuestionFindMany[0] as { select?: Record<string, boolean> })
      .select,
    { id: true, sourcePaperId: true },
  );
});

test('public catalogue routes declare ISR revalidation without await connection() or no-store', async () => {
  const root = process.cwd();
  const mockTestsPage = fs.readFileSync(
    path.join(root, 'app/mock-tests/page.tsx'),
    'utf8',
  );
  const mockTestExamPage = fs.readFileSync(
    path.join(root, 'app/mock-tests/[examKey]/page.tsx'),
    'utf8',
  );
  const mockTestData = fs.readFileSync(
    path.join(root, 'components/mock-tests/mock-test-data.ts'),
    'utf8',
  );
  const papersPage = fs.readFileSync(
    path.join(root, 'app/papers/page.tsx'),
    'utf8',
  );
  const practicePage = fs.readFileSync(
    path.join(root, 'app/mock-tests/[examKey]/[setSlug]/page.tsx'),
    'utf8',
  );

  assert.doesNotMatch(mockTestsPage, /\bconnection\s*\(/);
  assert.match(mockTestsPage, /export const revalidate = 21600/);

  assert.doesNotMatch(mockTestExamPage, /\bconnection\s*\(/);
  assert.match(mockTestExamPage, /export const revalidate = 21600/);

  assert.doesNotMatch(papersPage, /\bconnection\s*\(/);
  assert.match(papersPage, /export const revalidate = 28800/);

  assert.match(practicePage, /\bconnection\s*\(/);

  // fetchMockTestCatalogue & fetchMockTestExamPage use 6-hour revalidation;
  // Only the public setup is briefly cached. The attempt proxy stays no-store.
  const catalogueFetchBlock = mockTestData.slice(
    mockTestData.indexOf('fetchMockTestCatalogue'),
    mockTestData.indexOf('fetchMockTestSet'),
  );
  assert.doesNotMatch(catalogueFetchBlock, /cache:\s*['"]no-store['"]/);
  assert.match(
    catalogueFetchBlock,
    /revalidate:\s*(21600|MOCK_TESTS_REVALIDATE_SECONDS)/,
  );

  const practiceFetchBlock = mockTestData.slice(
    mockTestData.indexOf('fetchMockTestSet'),
    mockTestData.indexOf('proxyMockTestBackendRequest'),
  );
  assert.match(practiceFetchBlock, /fetchMockTestSet = cache\(/);
  assert.match(practiceFetchBlock, /revalidate:\s*60/);
  const proxyBlock = mockTestData.slice(
    mockTestData.indexOf('proxyMockTestBackendRequest'),
  );
  assert.match(proxyBlock, /cache:\s*['"]no-store['"]/);

  // Revalidation query parser also handles mock-tests scope cleanly.
  assert.ok(typeof parsePaperRevalidationQuery === 'function');
  const notifyMod = await import('../src/lib/notify-jobs-revalidation.js');
  assert.equal(typeof notifyMod.parseMockTestRevalidationQuery, 'function');
  assert.deepEqual(
    notifyMod.parseMockTestRevalidationQuery(
      new URLSearchParams('scope=mock-tests'),
    ),
    ['/mock-tests', '/sitemap.xml'],
  );
  assert.deepEqual(
    notifyMod.parseMockTestRevalidationQuery(
      new URLSearchParams('scope=mock-tests&examKey=ssc-cgl'),
    ),
    ['/mock-tests', '/mock-tests/ssc-cgl', '/sitemap.xml'],
  );
  assert.equal(
    notifyMod.parseMockTestRevalidationQuery(
      new URLSearchParams('scope=mock-tests&examKey=bad key'),
    ),
    null,
  );
});

test('POST /api/admin/import-mock-tests notifies Next revalidation after commit', async (t) => {
  const notifiedUrls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    notifiedUrls.push(String(input));
    return Response.json({
      revalidated: ['/mock-tests', '/mock-tests/ssc-cgl'],
    });
  });

  const app = Fastify();
  const token = 'test-ingest-token-1234567890abcdef';
  registerImportMockTestsRoutes(
    app,
    {
      INGEST_TOKEN: token,
      FRONTEND_REVALIDATE_URL: 'https://hodivo.app/api/revalidate-jobs',
    },
    {
      slaveDatabase: null,
      importMockTestPaperFn: async () => ({
        ruleId: null,
        sourcePaperId: 'ssc-cgl-test-p1',
        setId: 'ssc-cgl:test-p1',
        questionCount: 1,
        isCountOnly: true,
      }),
    },
  );

  try {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/import-mock-tests',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        paper: {
          exam: {
            groupId: 'ssc',
            groupLabel: 'SSC',
            examKey: 'ssc-cgl',
            examName: 'SSC CGL',
          },
          sourcePaper: {
            sourcePaperId: 'ssc-cgl-test-p1',
            setSlug: 'test-p1',
            title: 'SSC CGL Test P1',
            examCycleYear: 2025,
            stageId: 'tier-2',
            stageLabel: 'Tier II',
            paperTypeId: 'paper-1',
            paperTypeLabel: 'Paper 1',
            sittingDate: null,
            shift: null,
            verificationStatus: 'pending',
          },
          questionIds: ['ssc-cgl-test-p1-q1'],
          questions: [
            {
              id: 'ssc-cgl-test-p1-q1',
              sourcePaperId: 'ssc-cgl-test-p1',
              sourceQuestionNumber: 1,
              sectionId: 'quantitative-aptitude',
              topicId: 'algebra',
              language: 'en',
              prompt: '1 + 1 = ?',
              options: [
                { id: 'a', text: '1' },
                { id: 'b', text: '2' },
              ],
              correctOptionId: 'b',
              answerSource: 'derived',
              explanation: '2',
            },
          ],
        },
        mode: 'count-only',
        ruleVersionId: null,
      },
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(notifiedUrls, [
      'https://hodivo.app/api/revalidate-jobs?scope=mock-tests&examKey=ssc-cgl',
    ]);
  } finally {
    await app.close();
  }
});

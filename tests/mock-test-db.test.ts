import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import { importMockTestsV0 } from '../src/lib/mock-test-importer';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts';
import { registerMockTestRoutes } from '../src/routes/mock-tests';

const DATABASE_URL = process.env.DATABASE_URL;

function createTestPrisma(): PrismaClient {
  if (!DATABASE_URL) {
    throw new Error('DATABASE_URL is required for database tests.');
  }
  const adapter = new PrismaPg({ connectionString: DATABASE_URL });
  return new PrismaClient({ adapter });
}

test('1. Running importMockTestsV0 twice produces one rule, one set, and seven unique questions', async () => {
  const db = createTestPrisma();
  try {
    await importMockTestsV0(db);
    await importMockTestsV0(db);

    const rules = await db.examRuleVersion.findMany({
      where: { id: 'ssc-cgl-tier-2-paper-1-2024-v1' },
    });
    const sets = await db.mockTestSet.findMany({
      where: { examKey: 'ssc-cgl', setSlug: '2024-tier-2-paper-1' },
    });
    const questions = await db.mockQuestion.findMany({
      where: { sourcePaperId: 'ssc-cgl-2024-t2-p1' },
    });

    assert.equal(rules.length, 1);
    assert.equal(rules[0]?.isPublished, true);
    assert.equal(sets.length, 1);
    assert.equal(sets[0]?.isCountOnly, true);
    assert.equal(questions.length, 7);
    for (const q of questions) {
      assert.equal(q.answerSource, 'derived');
      assert.equal(q.examPaperId, null);
    }
  } finally {
    await db.$disconnect();
  }
});

test('2. Starting an attempt and recreating the store preserves its question list and order', async () => {
  const db1 = createTestPrisma();
  const db2 = createTestPrisma();
  try {
    await importMockTestsV0(db1);
    const store1 = createMockTestDbAttemptStore(db1);
    const started = await store1.startAttempt({
      examKey: 'ssc-cgl',
      setSlug: '2024-tier-2-paper-1',
      ownerToken: 'owner-session-1',
    });
    assert.ok(started);
    assert.equal(started.questionIds.length, 7);

    const store2 = createMockTestDbAttemptStore(db2);
    const loaded = await store2.getAttemptForOwner(
      started.attemptId,
      'owner-session-1',
    );
    assert.ok(loaded);
    assert.deepEqual(loaded.questionIds, started.questionIds);
  } finally {
    await db1.$disconnect();
    await db2.$disconnect();
  }
});

test('3. Q3=C and Q5=A produce 1 correct, 1 incorrect, and 5 skipped; retry contains 6 questions', async () => {
  const db = createTestPrisma();
  try {
    await importMockTestsV0(db);
    const store = createMockTestDbAttemptStore(db);
    const started = await store.startAttempt({
      examKey: 'ssc-cgl',
      setSlug: '2024-tier-2-paper-1',
      ownerToken: 'owner-session-2',
    });
    assert.ok(started);

    const result = await store.submitAttempt({
      attemptId: started.attemptId,
      ownerToken: 'owner-session-2',
      examKey: 'ssc-cgl',
      setSlug: '2024-tier-2-paper-1',
      answers: {
        'ssc-cgl-2024-t2-p1-q3': 'c',
        'ssc-cgl-2024-t2-p1-q5': 'a',
      },
    });
    assert.ok(result);
    assert.equal(result.counts.correct, 1);
    assert.equal(result.counts.incorrect, 1);
    assert.equal(result.counts.skipped, 5);

    const retry = await store.startRetryFromAttempt({
      priorAttemptId: started.attemptId,
      ownerToken: 'owner-session-2',
      examKey: 'ssc-cgl',
      setSlug: '2024-tier-2-paper-1',
    });
    assert.ok(retry);
    assert.equal(retry.questionIds.length, 6);
    assert.ok(!retry.questionIds.includes('ssc-cgl-2024-t2-p1-q3'));
  } finally {
    await db.$disconnect();
  }
});

test('4. Repeated or concurrent submit returns one stable result', async () => {
  const db = createTestPrisma();
  try {
    await importMockTestsV0(db);
    const store = createMockTestDbAttemptStore(db);
    const started = await store.startAttempt({
      examKey: 'ssc-cgl',
      setSlug: '2024-tier-2-paper-1',
      ownerToken: 'owner-session-3',
    });
    assert.ok(started);

    const [first, second] = await Promise.all([
      store.submitAttempt({
        attemptId: started.attemptId,
        ownerToken: 'owner-session-3',
        examKey: 'ssc-cgl',
        setSlug: '2024-tier-2-paper-1',
        answers: { 'ssc-cgl-2024-t2-p1-q3': 'c' },
      }),
      store.submitAttempt({
        attemptId: started.attemptId,
        ownerToken: 'owner-session-3',
        examKey: 'ssc-cgl',
        setSlug: '2024-tier-2-paper-1',
        answers: { 'ssc-cgl-2024-t2-p1-q3': 'a' },
      }),
    ]);

    assert.ok(first);
    assert.ok(second);
    assert.deepEqual(first, second);
  } finally {
    await db.$disconnect();
  }
});

test('5. Unknown or unauthorized attempt is rejected, and initial client payload omits answers and explanations', async () => {
  const db = createTestPrisma();
  try {
    await importMockTestsV0(db);
    const store = createMockTestDbAttemptStore(db);
    const started = await store.startAttempt({
      examKey: 'ssc-cgl',
      setSlug: '2024-tier-2-paper-1',
      ownerToken: 'owner-session-4',
    });
    assert.ok(started);

    const wrongOwner = await store.getAttemptForOwner(
      started.attemptId,
      'other-session',
    );
    assert.equal(wrongOwner, null);

    const wrongSubmit = await store.submitAttempt({
      attemptId: started.attemptId,
      ownerToken: 'other-session',
      examKey: 'ssc-cgl',
      setSlug: '2024-tier-2-paper-1',
      answers: {},
    });
    assert.equal(wrongSubmit, null);

    const unknownSubmit = await store.submitAttempt({
      attemptId: 'non-existent-attempt',
      ownerToken: 'owner-session-4',
      examKey: 'ssc-cgl',
      setSlug: '2024-tier-2-paper-1',
      answers: {},
    });
    assert.equal(unknownSubmit, null);

    const clientSet = await store.getSetForClient(
      'ssc-cgl',
      '2024-tier-2-paper-1',
    );
    assert.ok(clientSet);
    for (const q of clientSet.questions) {
      assert.equal('correctOptionId' in q, false);
      assert.equal('explanation' in q, false);
    }
  } finally {
    await db.$disconnect();
  }
});

test('6. Fastify /api/mock-tests routes with signed-in session: catalogue, topic counts, section, 1-question topic, empty topic 404, and resume', async () => {
  const db = createTestPrisma();
  const app = Fastify();
  const fakeAuth = {
    api: {
      getSession: async ({ headers }: { headers: Headers }) =>
        headers.get('cookie')?.includes('session=valid')
          ? {
              user: { id: 'db-test-user', email: 'student@example.com' },
              session: {
                id: 'db-sess-1',
                expiresAt: new Date(Date.now() + 60_000),
              },
            }
          : null,
    },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];
  registerMockTestRoutes(app, fakeAuth, db, db);
  try {
    await importMockTestsV0(db);

    // 0. Catalogue and exam page counts come from the same approved DB bank
    const catRes = await app.inject({ method: 'GET', url: '/api/mock-tests' });
    assert.equal(catRes.statusCode, 200);
    const catBody = catRes.json() as {
      exams: Array<{ examKey: string; questionCount: number }>;
    };
    assert.equal(catBody.exams.length, 1);
    assert.equal(catBody.exams[0]?.questionCount, 7);

    const examRes = await app.inject({
      method: 'GET',
      url: '/api/mock-tests/ssc-cgl',
    });
    assert.equal(examRes.statusCode, 200);
    const examBody = examRes.json() as {
      totalQuestions: number;
      sections: Array<{ sectionId: string; questionCount: number }>;
      topics: Array<{
        sectionId: string;
        topicId: string;
        questionCount: number;
      }>;
    };
    assert.equal(examBody.totalQuestions, 7);
    assert.equal(examBody.topics.length, 7);

    // Unauthenticated start is rejected with 401
    const unauthStart = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/section-quantitative-aptitude/start',
    });
    assert.equal(unauthStart.statusCode, 401);

    const cookie = 'session=valid';

    // 1. Quantitative Aptitude section -> 3 questions
    const sectionStart = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/section-quantitative-aptitude/start',
      headers: { cookie },
    });
    assert.equal(sectionStart.statusCode, 200);
    const sectionBody = sectionStart.json() as {
      attemptId: string;
      questionIds: string[];
    };
    assert.equal(sectionBody.questionIds.length, 3);

    // 2. Resume via GET /attempt
    const resumeRes = await app.inject({
      method: 'GET',
      url: `/api/mock-tests/ssc-cgl/section-quantitative-aptitude/attempt?attemptId=${sectionBody.attemptId}`,
      headers: { cookie },
    });
    assert.equal(resumeRes.statusCode, 200);
    const resumed = resumeRes.json() as {
      attemptId: string;
      questionIds: string[];
    };
    assert.deepEqual(resumed.questionIds, sectionBody.questionIds);

    // 3. Ratio and Proportion topic -> exactly Q3
    const topicStart = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/topic-quantitative-aptitude--ratio-and-proportion/start',
      headers: { cookie },
    });
    assert.equal(topicStart.statusCode, 200);
    const topicBody = topicStart.json() as {
      attemptId: string;
      questionIds: string[];
    };
    assert.deepEqual(topicBody.questionIds, ['ssc-cgl-2024-t2-p1-q3']);

    // Selecting C -> 1 correct, 0 incorrect, 0 skipped
    const topicSubmit = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/topic-quantitative-aptitude--ratio-and-proportion/submit',
      headers: { cookie },
      payload: {
        attemptId: topicBody.attemptId,
        answers: { 'ssc-cgl-2024-t2-p1-q3': 'c' },
      },
    });
    assert.equal(topicSubmit.statusCode, 200);
    const topicResult = topicSubmit.json() as {
      counts: { correct: number; incorrect: number; skipped: number };
    };
    assert.deepEqual(topicResult.counts, {
      correct: 1,
      incorrect: 0,
      skipped: 0,
    });

    // Wrong answer -> 1-question retry
    const topicStart2 = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/topic-quantitative-aptitude--ratio-and-proportion/start',
      headers: { cookie },
    });
    const topicBody2 = topicStart2.json() as { attemptId: string };
    await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/topic-quantitative-aptitude--ratio-and-proportion/submit',
      headers: { cookie },
      payload: {
        attemptId: topicBody2.attemptId,
        answers: { 'ssc-cgl-2024-t2-p1-q3': 'a' },
      },
    });
    const topicRetry = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/topic-quantitative-aptitude--ratio-and-proportion/retry',
      headers: { cookie },
      payload: { priorAttemptId: topicBody2.attemptId },
    });
    assert.equal(topicRetry.statusCode, 200);
    const retryBody = topicRetry.json() as { questionIds: string[] };
    assert.deepEqual(retryBody.questionIds, ['ssc-cgl-2024-t2-p1-q3']);

    // 4. Empty or unknown topic -> 404
    const emptyTopic = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/topic-quantitative-aptitude--non-existent/start',
      headers: { cookie },
    });
    assert.equal(emptyTopic.statusCode, 404);
  } finally {
    await app.close();
    await db.$disconnect();
  }
});

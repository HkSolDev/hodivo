import assert from 'node:assert/strict';
import test from 'node:test';
import { proxyMockTestBackendRequest } from '../components/mock-tests/mock-test-data.js';
import Fastify from 'fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/index.js';
import { importMockTestsV0 } from '../src/lib/mock-test-importer';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts';
import { registerMockTestRoutes } from '../src/routes/mock-tests';
import { registerImportMockTestsRoutes } from '../src/routes/import-mock-tests';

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
    assert.equal(sets[0]?.isCountOnly, false);
    assert.equal(sets[0]?.ruleVersionId, 'ssc-cgl-tier-2-paper-1-2024-v1');
    assert.equal(questions.length, 7);
    for (const q of questions) {
      assert.equal(q.answerSource, 'official_final');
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

async function oneWrongAnswer(
  store: ReturnType<typeof createMockTestDbAttemptStore>,
  attemptId: string,
  ownerToken: string,
): Promise<Record<string, string>> {
  const attempt = await store.getAttemptForOwner(attemptId, ownerToken);
  const [question] = attempt?.questionSnapshots as unknown as {
    id: string;
    options: { id: string }[];
    correctOptionId: string;
  }[];
  const wrong = question.options.find((o) => o.id !== question.correctOptionId);
  return { [question.id]: wrong!.id };
}

test('3. Q3=C and Q5=A produce 1 correct, 1 incorrect, and 5 skipped; retry contains the wrong answer only', async () => {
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
    // Only the wrong answer comes back; skipped questions stay out.
    assert.deepEqual(retry.questionIds, ['ssc-cgl-2024-t2-p1-q5']);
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
    assert.equal('questions' in clientSet, false);
    for (const q of started.questions) {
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

test('7. Full paper enforces server timed groups, rejects locked-group answers, and scores +3/-1 marks via rule', async () => {
  const db = createTestPrisma();
  let fakeNowMs = Date.UTC(2026, 11, 16, 10, 0, 0);
  const store = createMockTestDbAttemptStore(db, { now: () => fakeNowMs });
  const app = Fastify();
  const fakeAuth = {
    api: {
      getSession: async ({ headers }: { headers: Headers }) =>
        headers.get('cookie')?.includes('session=valid')
          ? {
              user: { id: 'timed-user-1', email: 'timed@example.com' },
              session: {
                id: 'timed-sess-1',
                expiresAt: new Date(Date.now() + 60_000),
              },
            }
          : null,
    },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];
  registerMockTestRoutes(app, fakeAuth, db, db, store);

  try {
    await importMockTestsV0(db);

    const paperSet = await store.getSetForClient(
      'ssc-cgl',
      '2024-tier-2-paper-1',
    );
    assert.ok(paperSet);
    assert.equal(paperSet.isTimed, true);
    assert.equal(paperSet.overallDurationSeconds, 8100);
    assert.equal(paperSet.timedGroups?.length, 3);

    const topicSet = await store.getSetForClient(
      'ssc-cgl',
      'topic-quantitative-aptitude--ratio-and-proportion',
    );
    assert.ok(topicSet);
    assert.equal(topicSet.isTimed, false);

    const cookie = 'session=valid';
    const startRes = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1/start',
      headers: { cookie },
    });
    assert.equal(startRes.statusCode, 200);
    const started = startRes.json() as {
      attemptId: string;
      groupWindows?: Array<{
        groupId: string;
        opensAtMs: number;
        closesAtMs: number;
      }>;
      serverNowMs?: number;
    };
    assert.equal(started.groupWindows?.length, 3);
    assert.equal(typeof started.serverNowMs, 'number');

    // Save Section I question (q3=c, correct) while Section I is open
    const saveSec1 = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1/answer',
      headers: { cookie },
      payload: {
        attemptId: started.attemptId,
        questionId: 'ssc-cgl-2024-t2-p1-q3',
        optionId: 'c',
      },
    });
    assert.equal(saveSec1.statusCode, 200);

    // Reject Section II question (q64) while Section I is still active
    const rejectFuture = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1/answer',
      headers: { cookie },
      payload: {
        attemptId: started.attemptId,
        questionId: 'ssc-cgl-2024-t2-p1-q64',
        optionId: 'a',
      },
    });
    assert.equal(rejectFuture.statusCode, 400);

    // Advance clock into Section II (t = 61 min)
    fakeNowMs += 61 * 60 * 1000;

    // Section I is now locked
    const rejectLockedSec1 = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1/answer',
      headers: { cookie },
      payload: {
        attemptId: started.attemptId,
        questionId: 'ssc-cgl-2024-t2-p1-q5',
        optionId: 'c',
      },
    });
    assert.equal(rejectLockedSec1.statusCode, 400);

    // Save Section II question (q64=b, incorrect)
    const saveSec2 = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1/answer',
      headers: { cookie },
      payload: {
        attemptId: started.attemptId,
        questionId: 'ssc-cgl-2024-t2-p1-q64',
        optionId: 'b',
      },
    });
    assert.equal(saveSec2.statusCode, 200);

    // Finalize after deadline -> grades server-accepted answers (+3 - 1 = +2 marks)
    fakeNowMs += 90 * 60 * 1000;
    const submitRes = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1/submit',
      headers: { cookie },
      payload: {
        attemptId: started.attemptId,
        answers: {
          'ssc-cgl-2024-t2-p1-q5': 'c', // must be ignored since Section I closed
        },
      },
    });
    assert.equal(submitRes.statusCode, 200);
    const graded = submitRes.json() as {
      counts: { correct: number; incorrect: number; skipped: number };
      overallMarksScaled?: number;
      maxMarksScaled?: number;
      markingBreakdown?: string;
    };
    assert.deepEqual(graded.counts, { correct: 1, incorrect: 1, skipped: 5 });
    assert.equal(graded.overallMarksScaled, 200);
    assert.equal(graded.maxMarksScaled, 2100);
    assert.match(graded.markingBreakdown ?? '', /= 2 marks\./);
  } finally {
    await app.close();
    await db.$disconnect();
  }
});

test('8. POST /api/admin/import-mock-tests writes rule, questions, and rule-bound set to primary and slave DBs', async () => {
  const db = createTestPrisma();
  const app = Fastify();
  const token = 'test-ingest-token-1234567890abcdef';
  registerImportMockTestsRoutes(
    app,
    { ...process.env, INGEST_TOKEN: token },
    { database: db, slaveDatabase: db },
  );

  try {
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/import-mock-tests',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        rule: {
          id: 'ssc-cgl-tier-2-paper-1-2024-v1',
          examKey: 'ssc-cgl',
          stageId: 'tier-2',
          paperTypeId: 'paper-1',
          version: '2024.1',
          coveredCycles: [2024],
          verificationStatus: 'verified',
          sources: [],
          sections: [{ sectionId: 'quantitative-aptitude', questionQuota: 30 }],
          markingScale: 1,
          correctAwardScaled: 3,
          incorrectPenaltyScaled: 1,
          blankAwardScaled: 0,
        },
        paper: {
          exam: {
            groupId: 'ssc',
            groupLabel: 'SSC',
            examKey: 'ssc-cgl',
            examName: 'SSC CGL',
          },
          sourcePaper: {
            sourcePaperId: 'ssc-cgl-2026-t2-p1-http-test',
            setSlug: '2026-tier-2-paper-1-http-test',
            title: 'SSC CGL 2026 Tier-II · HTTP Import Test',
            examCycleYear: 2026,
            stageId: 'tier-2',
            stageLabel: 'Tier II',
            paperTypeId: 'paper-1',
            paperTypeLabel: 'Paper 1',
            sittingDate: '2026-02-01',
            shift: '09:00-12:00',
            verificationStatus: 'verified',
          },
          questionIds: ['ssc-cgl-2026-t2-p1-http-test-q1'],
          questions: [
            {
              id: 'ssc-cgl-2026-t2-p1-http-test-q1',
              sourcePaperId: 'ssc-cgl-2026-t2-p1-http-test',
              sourceQuestionNumber: 1,
              sectionId: 'quantitative-aptitude',
              topicId: 'algebra',
              language: 'en',
              prompt: 'Solve x + 1 = 3.',
              options: [
                { id: 'a', text: '1' },
                { id: 'b', text: '2' },
              ],
              correctOptionId: 'b',
              answerSource: 'official_final',
              explanation: 'x = 2.',
            },
          ],
        },
      },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as {
      status: string;
      results: Array<{ target: string; setId: string; isCountOnly: boolean }>;
    };
    assert.equal(body.status, 'ok');
    assert.equal(body.results.length, 2);
    assert.equal(
      body.results[0]?.setId,
      'ssc-cgl:2026-tier-2-paper-1-http-test',
    );
    assert.equal(body.results[0]?.isCountOnly, false);

    const createdSet = await db.mockTestSet.findUnique({
      where: { id: 'ssc-cgl:2026-tier-2-paper-1-http-test' },
    });
    assert.ok(createdSet);
    assert.equal(createdSet.isCountOnly, false);
    assert.equal(createdSet.ruleVersionId, 'ssc-cgl-tier-2-paper-1-2024-v1');
  } finally {
    await db.mockTestSet.deleteMany({
      where: { id: 'ssc-cgl:2026-tier-2-paper-1-http-test' },
    });
    await db.mockQuestion.deleteMany({
      where: { sourcePaperId: 'ssc-cgl-2026-t2-p1-http-test' },
    });
    await app.close();
    await db.$disconnect();
  }
});

test(
  'mock-test attempt writes sync to the replica for owner-only history and resume',
  {
    skip: !process.env.TEST_MOCK_ATTEMPT_REPLICA_URL,
  },
  async () => {
    const master = createTestPrisma();
    const replica = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.TEST_MOCK_ATTEMPT_REPLICA_URL,
      }),
    });
    const { applySyncEvent } = await import('../src/worker/sync-worker.js');
    const { publishPendingOutbox } = await import('../src/lib/sync-outbox.js');
    const writes = createMockTestDbAttemptStore(master);
    const reads = createMockTestDbAttemptStore(replica);
    const ownerToken = 'user:mock-attempt-replication-test';
    const examKey = 'ssc-cgl';
    const setSlug = '2024-tier-2-paper-1';
    try {
      await importMockTestsV0(master);
      const attempt = await writes.startAttempt({
        ownerToken,
        examKey,
        setSlug,
      });
      assert.ok(attempt);
      const sync = () =>
        applySyncEvent(
          {
            entityType: 'MOCK_TEST_ATTEMPT',
            entityId: attempt.attemptId,
          },
          master,
          replica,
        );
      assert.equal(
        await replica.mockTestAttempt.count({
          where: { id: attempt.attemptId },
        }),
        0,
      );
      const question = attempt.questions[0]!;
      const option = question.options[0]!;
      await writes.saveAnswer({
        ownerToken,
        examKey,
        attemptId: attempt.attemptId,
        questionId: question.id,
        optionId: option.id,
      });
      assert.equal(
        await master.syncOutbox.count({
          where: {
            entityType: 'MOCK_TEST_ATTEMPT',
            entityId: attempt.attemptId,
          },
        }),
        2,
      );

      const publication = await publishPendingOutbox({
        database: master,
        entityTypes: ['MOCK_TEST_ATTEMPT'],
        async publishEvents(events) {
          const event = events.find(
            ({ entityId }) => entityId === attempt.attemptId,
          );
          if (!event || event.entityType !== 'MOCK_TEST_ATTEMPT')
            return new Set();
          await applySyncEvent(event, master, replica);
          return new Set([`${event.entityType}:${event.entityId}`]);
        },
      });
      assert.equal(publication.markedSent, 2);
      await Promise.all([sync(), sync()]);
      const resume = { ownerToken, examKey, attemptId: attempt.attemptId };
      assert.equal(
        (await reads.resumeAttempt(resume))?.selections[question.id],
        option.id,
      );
      assert.equal(
        await reads.resumeAttempt({
          ...resume,
          ownerToken: 'user:someone-else',
        }),
        null,
      );
      assert.deepEqual(await reads.listAttempts('user:someone-else'), []);
      assert.equal(
        (await reads.listAttempts(ownerToken))[0]?.id,
        attempt.attemptId,
      );

      const result = await writes.submitAttempt({
        ...resume,
        setSlug,
        answers: { [question.id]: option.id },
      });
      assert.ok(result);
      await sync();
      const finalized = await reads.resumeAttempt(resume);
      assert.equal(finalized?.status, 'finalized');
      assert.deepEqual(finalized.result, result);
    } finally {
      await Promise.all([master.$disconnect(), replica.$disconnect()]);
    }
  },
);

test('virtual practice keeps its own history, result and retry identity', async (t) => {
  const db = createTestPrisma();
  t.after(() => db.$disconnect());
  await importMockTestsV0(db);
  const store = createMockTestDbAttemptStore(db);
  const ownerToken = 'practice-history';
  const examKey = 'ssc-cgl';
  for (const setSlug of [
    'section-quantitative-aptitude',
    'topic-quantitative-aptitude--ratio-and-proportion',
  ]) {
    const input = { ownerToken, examKey, setSlug };
    const set = await store.getSetForClient(examKey, setSlug);
    const start = await store.startAttempt(input);
    assert.ok(start && set);
    const attempt = { ...input, attemptId: start.attemptId };
    const identity = { examKey, setSlug, title: set.title };
    assert.deepEqual((await store.listAttempts(ownerToken))[0]?.set, identity);
    const result = await store.submitAttempt({
      ...attempt,
      setSlug: 'wrong-route',
      answers: await oneWrongAnswer(store, start.attemptId, ownerToken),
    });
    assert.equal(result?.setSlug, setSlug);
    assert.equal(result?.title, set.title);
    const retry = await store.startRetryFromAttempt({
      ...input,
      priorAttemptId: start.attemptId,
    });
    assert.ok(retry);
    const resumed = await store.resumeAttempt({
      ...input,
      attemptId: retry.attemptId,
    });
    assert.equal(resumed?.setSlug, setSlug);
    assert.equal(resumed?.isRetry, true);
    assert.equal(resumed?.deadlineAtMs, null);
  }
});

test('untimed practice resumes with explicit retry state and labeled question snapshots', async (t) => {
  const db = createTestPrisma();
  t.after(() => db.$disconnect());
  await importMockTestsV0(db);
  const store = createMockTestDbAttemptStore(db);
  const input = {
    ownerToken: 'resume-section',
    examKey: 'ssc-cgl',
    setSlug: 'section-quantitative-aptitude',
  };
  const start = await store.startAttempt(input);
  assert.ok(start);
  const resumed = await store.resumeAttempt({
    ...input,
    attemptId: start.attemptId,
  });
  assert.ok(resumed);
  assert.equal(resumed.isRetry, false);
  assert.equal(resumed.deadlineAtMs, null);
  assert.equal(resumed.questions[0]?.sectionLabel, 'Quantitative Aptitude');
  assert.ok(resumed.questions[0]?.topicLabel);
  assert.deepEqual(start.questions, resumed.questions);
});

test('practice duration controls save, resume and the five-second submission grace', async (t) => {
  const db = createTestPrisma();
  t.after(() => db.$disconnect());
  await importMockTestsV0(db);
  const startMs = Date.now();
  let now = startMs;
  const store = createMockTestDbAttemptStore(db, { now: () => now });
  const input = {
    ownerToken: 'timed-practice',
    examKey: 'ssc-cgl',
    setSlug: 'section-quantitative-aptitude',
  };
  for (const elapsed of [15_000, 15_001]) {
    now = startMs;
    const start = await store.startAttempt(input);
    assert.ok(start);
    const { attemptId } = start;
    const questionId = start.questionIds[0]!;
    await db.mockTestAttempt.update({
      where: { id: attemptId },
      data: { durationSeconds: 10 },
    });
    const resume = await store.resumeAttempt({ ...input, attemptId });
    assert.equal(resume?.deadlineAtMs, startMs + 10_000);
    assert.equal(resume?.overallDurationSeconds, 10);
    now += elapsed;
    await assert.rejects(
      store.saveAnswer({ ...input, attemptId, questionId, optionId: 'a' }),
      /deadline/,
    );
    const result = await store.submitAttempt({
      ...input,
      attemptId,
      answers: { [questionId]: 'a' },
    });
    assert.equal(
      result?.counts.skipped,
      start.questionIds.length - Number(elapsed === 15_000),
    );
  }
});

test('practice start rejects client selection and preserves the owned sample across history, resume, submit and retry', async (t) => {
  const db = createTestPrisma();
  t.after(() => db.$disconnect());
  await importMockTestsV0(db);
  const app = Fastify();
  t.after(() => app.close());
  const userId = crypto.randomUUID();
  const auth = {
    api: {
      getSession: async () => ({
        user: { id: userId, email: 'student@example.com' },
        session: { id: 'session', expiresAt: new Date(Date.now() + 60_000) },
      }),
    },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];
  registerMockTestRoutes(app, auth, db, db);
  const examKey = 'ssc-cgl';
  const url = '/api/mock-tests/ssc-cgl/practice';
  const setup = {
    sections: ['reasoning', 'english'],
    count: 'all',
    time: 'pace',
  };
  const start = (payload: object) =>
    app.inject({ method: 'POST', url: url + '/start', payload });
  const page = await app.inject(url);
  assert.equal(page.statusCode, 200);
  assert.equal(page.json().questionCount, 7);
  assert.equal(page.json().paceSeconds, 54);
  for (const bad of [
    { sections: [] },
    { sections: ['english', 'missing'] },
    { count: 5 },
    { questionIds: [] },
    { questionIds: ['q1'] },
    { time: '15' },
  ]) {
    assert.equal((await start({ ...setup, ...bad })).statusCode, 400);
  }
  const topic =
    '/api/mock-tests/ssc-cgl/topic-quantitative-aptitude--ratio-and-proportion/start';
  assert.equal(
    (await app.inject({ method: 'POST', url: topic, payload: setup }))
      .statusCode,
    400,
  );
  const topicStart = await app.inject({
    method: 'POST',
    url: topic,
    payload: { ...setup, sections: ['quantitative-aptitude'], time: 1 },
  });
  assert.deepEqual(topicStart.json().questionIds, ['ssc-cgl-2024-t2-p1-q3']);
  assert.equal(topicStart.json().durationSeconds, 60);
  // A topic session keeps its topic in history, title and "Practise again".
  assert.equal(
    topicStart.json().setSlug,
    'topic-quantitative-aptitude--ratio-and-proportion',
  );
  assert.match(topicStart.json().title, /Ratio And Proportion \(1 question\)/);
  const started = await start(setup);
  assert.equal(started.statusCode, 200);
  const body = started.json();
  assert.equal(body.setSlug, 'practice');
  assert.equal(body.durationSeconds, 216);
  assert.equal(body.deadlineAtMs, body.serverNowMs + 216000);
  assert.equal(body.paceAvailable, true);
  assert.equal(body.questionCount, 4);
  assert.match(body.title, /Reasoning/);
  assert.match(body.title, /English/);
  assert.deepEqual(body.groupWindows, []);
  assert.doesNotMatch(started.body, /correctOptionId|explanation/);
  const { attemptId } = body;
  const input = {
    ownerToken: 'user:' + userId,
    examKey,
    attemptId,
    setSlug: 'practice',
  };
  const store = createMockTestDbAttemptStore(db);
  const row = await store.getAttemptForOwner(attemptId, input.ownerToken);
  assert.equal(row?.ruleVersionId, null);
  assert.equal(row?.durationSeconds, 216);
  assert.equal(row?.practiceSlug, 'practice');
  assert.equal(
    await store.resumeAttempt({ ...input, ownerToken: 'other' }),
    null,
  );
  assert.equal(
    (await store.listAttempts(input.ownerToken))[0]?.set.title,
    body.title,
  );
  const resume = await app.inject(url + '/attempt?attemptId=' + attemptId);
  assert.equal(resume.statusCode, 200);
  for (const field of [
    'title',
    'questionCount',
    'durationSeconds',
    'paceAvailable',
    'questions',
    'deadlineAtMs',
  ]) {
    assert.deepEqual(resume.json()[field], body[field]);
  }
  const post = (action: string, payload: object) =>
    app.inject({ method: 'POST', url: url + '/' + action, payload });
  const history = await app.inject('/api/mock-tests/attempts');
  assert.equal(history.json().attempts[0].set.title, body.title);
  assert.equal(history.json().attempts[0].set.setSlug, 'practice');
  const questionId = body.questionIds[0];
  assert.equal(
    (await post('answer', { attemptId, questionId, optionId: 'a' })).statusCode,
    200,
  );
  const second = await start({ ...setup, count: 3, time: 'none' });
  assert.equal(second.json().questionIds.includes(questionId), false);
  const answers = await oneWrongAnswer(store, attemptId, input.ownerToken);
  const result = (await post('submit', { attemptId, answers })).json();
  assert.equal(result.title, body.title);
  assert.equal(result.marksBasis, 'practice');
  assert.ok(result.overallMarksScaled < 0);
  assert.equal(result.setSlug, 'practice');
  const retry = (await post('retry', { priorAttemptId: attemptId })).json();
  const resumed = await store.resumeAttempt({
    ...input,
    attemptId: retry.attemptId,
  });
  assert.equal(resumed?.setSlug, 'practice');
  assert.equal(resumed?.deadlineAtMs, null);
  assert.equal(resumed?.questionCount, retry.questionIds.length);
  assert.equal(retry.title, resumed?.title);
});

test('a start without a body is unchanged through the Next proxy, and unknown exams stay 404', async (t) => {
  const db = createTestPrisma();
  t.after(() => db.$disconnect());
  await importMockTestsV0(db);
  const app = Fastify();
  t.after(() => app.close());
  const auth = {
    api: {
      getSession: async () => ({
        user: { id: crypto.randomUUID(), email: 'student@example.com' },
        session: { id: 'session', expiresAt: new Date(Date.now() + 60_000) },
      }),
    },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];
  registerMockTestRoutes(app, auth, db, db);

  // The proxy forwards an absent body as an empty text/plain string.
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const res = await app.inject({
      method: 'POST',
      url: new URL(url).pathname,
      headers: {
        'content-type':
          new Headers(init.headers).get('content-type') ??
          'text/plain;charset=UTF-8',
      },
      payload: init.body as string,
    });
    return new Response(res.body, { status: res.statusCode });
  });
  const viaProxy = (path: string, body?: object) =>
    proxyMockTestBackendRequest(
      new Request('http://localhost/x', {
        method: 'POST',
        ...(body
          ? {
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }
          : {}),
      }),
      path,
    );

  const section = '/api/mock-tests/ssc-cgl/section-quantitative-aptitude/start';
  const plain = await viaProxy(section);
  assert.equal(plain.status, 200);
  assert.equal(
    ((await plain.json()) as { questionIds: string[] }).questionIds.length,
    3,
  );

  const setup = { sections: ['quantitative-aptitude'], count: 2, time: 5 };
  const chosen = await viaProxy(section, setup);
  assert.equal(chosen.status, 200);
  assert.equal(
    ((await chosen.json()) as { questionCount: number }).questionCount,
    2,
  );

  const unknown = await viaProxy(
    '/api/mock-tests/no-such-exam/practice/start',
    setup,
  );
  assert.equal(unknown.status, 404);
});

test('seen questions come from the replica and only the owner of the attempt', async (t) => {
  const db = createTestPrisma();
  t.after(() => db.$disconnect());
  await importMockTestsV0(db);
  const reads: unknown[] = [];
  const answered = 'ssc-cgl-2024-t2-p1-q1';
  const queries: Prisma.MockQuestionFindManyArgs[] = [];
  let dropSelected = false;
  const replica = db.$extends({
    query: {
      mockQuestion: {
        findMany({ args, query }) {
          queries.push(args);
          if (dropSelected && !args.select) return Promise.resolve([]);
          return query(args);
        },
      },
    },
  });
  const readDatabase = {
    mockTestSet: db.mockTestSet,
    examRuleVersion: db.examRuleVersion,
    mockQuestion: replica.mockQuestion,
    mockTestAttempt: {
      findMany: async (args: { where: unknown }) => {
        reads.push(args.where);
        return [{ selections: { [answered]: 'a' } }];
      },
    },
  } as unknown as PrismaClient;
  const ownerToken = 'user:' + crypto.randomUUID();
  const store = createMockTestDbAttemptStore(db, {
    readDatabase,
  });
  const input = {
    examKey: 'ssc-cgl',
    setSlug: 'practice',
    ownerToken,
    setup: {
      sections: ['quantitative-aptitude'],
      count: 2,
      time: 'none' as const,
    },
  };
  const started = await store.startAttempt(input);
  assert.equal(started?.questionIds.includes(answered), false);
  assert.ok(started);
  assert.deepEqual(queries[0]?.select, { id: true, section: true });
  assert.deepEqual(queries[0]?.where?.section, {
    in: ['quantitative-aptitude'],
  });
  assert.equal(queries.length, 2);
  assert.deepEqual(queries[1]?.where?.id, { in: started.questionIds });
  assert.deepEqual(
    started.questions.map((q) => q.id),
    started.questionIds,
  );
  const resumed = await createMockTestDbAttemptStore(db).resumeAttempt({
    examKey: 'ssc-cgl',
    ownerToken,
    attemptId: started.attemptId,
  });
  assert.deepEqual(resumed?.questions, started.questions);
  assert.deepEqual(reads, [{ ownerToken, set: { examKey: 'ssc-cgl' } }]);
  dropSelected = true;
  await assert.rejects(store.startAttempt(input), /Questions changed/);
  assert.equal(await db.mockTestAttempt.count({ where: { ownerToken } }), 1);
});

test('concurrent review marks persist together in PostgreSQL', async (t) => {
  const db = createTestPrisma();
  t.after(() => db.$disconnect());
  await importMockTestsV0(db);
  const store = createMockTestDbAttemptStore(db);
  const input = {
    ownerToken: 'concurrent-marks',
    examKey: 'ssc-cgl',
    setSlug: 'section-quantitative-aptitude',
  };
  const start = await store.startAttempt(input);
  assert.ok(start && start.questionIds.length >= 2);
  const attempt = { ...input, attemptId: start.attemptId };
  await Promise.all(
    start.questionIds.map((questionId) =>
      store.saveMark({ ...attempt, questionId, marked: true }),
    ),
  );
  assert.deepEqual(
    (await store.resumeAttempt(attempt))?.markedQuestionIds,
    start.questionIds,
  );
});

test('the worker writes and clears optional practice fields in PostgreSQL', async (t) => {
  const { syncMockTestAttempt } = await import('../src/worker/sync-worker.js');
  const db = createTestPrisma();
  t.after(() => db.$disconnect());
  await importMockTestsV0(db);
  const store = createMockTestDbAttemptStore(db);
  const start = await store.startAttempt({
    ownerToken: 'practice-worker',
    examKey: 'ssc-cgl',
    setSlug: 'section-quantitative-aptitude',
  });
  assert.ok(start);
  const where = { id: start.attemptId };
  const attempt = await db.mockTestAttempt.findUniqueOrThrow({
    where,
    include: { ruleVersion: true },
  });
  let marks: string[] | null = start.questionIds;
  const source = {
    mockTestAttempt: {
      findUnique: async () => ({
        ...attempt,
        durationSeconds: 60,
        markedQuestionIds: marks,
      }),
    },
  } as unknown as PrismaClient;
  await syncMockTestAttempt(where.id, source, db);
  const copied = await db.mockTestAttempt.findUniqueOrThrow({ where });
  assert.equal(copied.durationSeconds, 60);
  assert.equal(copied.practiceSlug, 'section-quantitative-aptitude');
  assert.deepEqual(copied.markedQuestionIds, marks);
  marks = null;
  await syncMockTestAttempt(where.id, source, db);
  assert.equal(
    await db.mockTestAttempt.count({
      where: { ...where, markedQuestionIds: { equals: Prisma.DbNull } },
    }),
    1,
  );
});

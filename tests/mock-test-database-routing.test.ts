import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';

test('public mock-test catalogue uses the replica through normal app startup', async (t) => {
  const oldSlaveUrl = process.env.SLAVE_DATABASE_URL;
  process.env.SLAVE_DATABASE_URL = 'postgresql://localhost:1/mock_test_replica';
  t.after(() => {
    if (oldSlaveUrl === undefined) delete process.env.SLAVE_DATABASE_URL;
    else process.env.SLAVE_DATABASE_URL = oldSlaveUrl;
  });

  const { prisma, prismaRead } = await import('../src/db.js');
  const { buildApp } = await import('../src/app.js');
  assert.notEqual(prisma, prismaRead);
  const primary = t.mock.fn(async () => []);
  prisma.mockTestSet.findMany = primary;
  const replica = t.mock.fn(async () => []);
  prismaRead.mockTestSet.findMany = replica;

  const app = buildApp(undefined, {});
  t.after(() => app.close());
  const response = await app.inject('/api/mock-tests');
  assert.equal(response.statusCode, 200);
  assert.equal(primary.mock.callCount(), 0);
  assert.equal(replica.mock.callCount(), 1);
});

test('signed-in attempt resume and history read from the replica', async (t) => {
  const { prisma, prismaRead } = await import('../src/db.js');
  const { registerMockTestRoutes } =
    await import('../src/routes/mock-tests.js');
  const primary = t.mock.fn(async () => null);
  prisma.mockTestAttempt.findUnique = primary;
  const replica = t.mock.fn(async () => null);
  prismaRead.mockTestAttempt.findUnique = replica;
  const history = t.mock.fn(async () => []);
  const primaryHistory = t.mock.fn(async () => []);
  prisma.$queryRaw = primaryHistory;
  prismaRead.$queryRaw = history;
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
  t.after(() => app.close());
  registerMockTestRoutes(app, auth, prisma, prismaRead);
  const response = await app.inject(
    '/api/mock-tests/test-exam/test-set/attempt?attemptId=test-attempt',
  );
  assert.equal(response.statusCode, 404);
  assert.equal(primary.mock.callCount(), 0);
  assert.equal(replica.mock.callCount(), 1);
  const list = await app.inject('/api/mock-tests/attempts');
  assert.equal(list.statusCode, 200);
  assert.deepEqual(list.json(), { attempts: [], progress: [] });
  assert.equal(list.headers['cache-control'], 'private, no-store');
  assert.equal(primaryHistory.mock.callCount(), 0);
  assert.equal(history.mock.callCount(), 2);
  for (const {
    arguments: [sql, ...values],
  } of history.mock.calls) {
    assert.ok(values.includes('user:test-user'));
    assert.match(sql.join(''), /"ownerToken" = /);
  }
});

test('resume returns choices but hides the key and any result until finalization', async (t) => {
  const { registerMockTestRoutes } =
    await import('../src/routes/mock-tests.js');
  const savedResult = { review: [{ derivedAnswerOptionId: 'b' }] };
  const attempt = {
    id: 'test-attempt',
    ownerToken: 'user:test-user',
    set: { examKey: 'test-exam' },
    questionIds: ['q1'],
    questionSnapshots: [
      {
        id: 'q1',
        options: [{ id: 'a', text: 'First choice', isCorrect: false }],
        correctOptionIds: ['b', 'c'],
        explanation: 'Answer explanation',
      },
    ],
    selections: { q1: ['a'] },
    status: 'in_progress',
    result: savedResult,
    createdAt: new Date(),
    priorAttemptId: null,
    ruleVersion: null,
  };
  const database = {
    mockTestAttempt: { findUnique: async () => attempt },
    examRuleVersion: { findMany: async () => [] },
  } as unknown as Parameters<typeof registerMockTestRoutes>[2];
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
  t.after(() => app.close());
  registerMockTestRoutes(app, auth, database, database);
  const url =
    '/api/mock-tests/test-exam/test-set/attempt?attemptId=test-attempt';

  const active = await app.inject(url);
  assert.equal(active.statusCode, 200);
  const body = active.json();
  assert.equal(body.result, null);
  assert.deepEqual(body.selections, { q1: ['a'] });
  assert.equal(body.questions[0].allowsMultiple, true);
  assert.deepEqual(body.questions[0].options, [
    { id: 'a', text: 'First choice' },
  ]);
  assert.doesNotMatch(
    active.body,
    /correctOptionId|explanation|derivedAnswerOptionId/,
  );

  attempt.status = 'finalized';
  const completed = await app.inject(url);
  assert.equal(completed.statusCode, 200);
  assert.deepEqual(completed.json().result, savedResult);
});

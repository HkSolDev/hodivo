import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import Fastify from 'fastify';
import type { PrismaClient } from '../generated/prisma/index.js';
import type { AppAuth } from '../src/auth/auth.js';
import type { MockAiLimits } from '../src/lib/mock-ai/limits.js';
import { registerMockAiRoutes } from '../src/routes/mock-ai.js';

type AttemptRecord = {
  id: string;
  ownerToken: string;
  status: string;
  set: { examKey: string };
  ruleVersion: Record<string, unknown>;
  questionSnapshots: Array<{
    id: string;
    questionType: string;
    prompt: string;
    options: Array<{ id: string; text: string }>;
    correctOptionId: string;
  }>;
  selections: Record<string, unknown>;
};

const baseAttempt = (
  overrides: Partial<AttemptRecord> = {},
): AttemptRecord => ({
  id: 'a1',
  ownerToken: 'user:u1',
  status: 'finalized',
  set: { examKey: 'ssc' },
  ruleVersion: {},
  questionSnapshots: [
    {
      id: 'q1',
      questionType: 'single-choice',
      prompt: 'Two plus two?',
      options: [
        { id: 'a', text: '3' },
        { id: 'b', text: '4' },
      ],
      correctOptionId: 'b',
    },
  ],
  selections: { q1: 'b' },
  ...overrides,
});

function buildApp(
  t: TestContext,
  options: {
    userId?: string | null;
    attempts?: Record<string, AttemptRecord>;
    limits?: MockAiLimits | null;
  } = {},
) {
  const {
    userId = 'u1',
    attempts = { a1: baseAttempt() },
    limits = { chatLeft: async () => 5 } as unknown as MockAiLimits,
  } = options;

  const auth = {
    api: {
      getSession: async () =>
        userId
          ? {
              user: { id: userId },
              session: { expiresAt: new Date(Date.now() + 60_000) },
            }
          : null,
    },
  } as unknown as AppAuth;

  const replica = {
    mockTestAttempt: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        attempts[where.id] ?? null,
    },
    mockChatMessage: {
      findMany: async () => [],
    },
  } as unknown as PrismaClient;

  const app = Fastify({ logger: false });
  registerMockAiRoutes(app, {
    auth,
    primary: {} as unknown as PrismaClient,
    replica,
    generate: null,
    limits,
  });
  t.after(() => app.close());
  return app;
}

const post = (
  app: ReturnType<typeof Fastify>,
  action: 'explain' | 'explanation-vote' | 'chat',
  payload: Record<string, unknown>,
) =>
  app.inject({
    method: 'POST',
    url: `/api/mock-tests/ssc/set-1/${action}`,
    payload,
  });

test('returns 401 when signed out', async (t) => {
  const app = buildApp(t, { userId: null });
  const res = await post(app, 'explain', { attemptId: 'a1', questionId: 'q1' });
  assert.equal(res.statusCode, 401);
});

test('returns 400 when attemptId or questionId is missing', async (t) => {
  const app = buildApp(t);
  for (const payload of [
    {},
    { attemptId: 'a1' },
    { questionId: 'q1' },
    { attemptId: '', questionId: 'q1' },
  ]) {
    const res = await post(app, 'explain', payload);
    assert.equal(res.statusCode, 400);
    assert.equal(res.headers['cache-control'], 'private, no-store');
  }
});

test('returns 503 when limits is null', async (t) => {
  const app = buildApp(t, { limits: null });
  const res = await post(app, 'explain', { attemptId: 'a1', questionId: 'q1' });
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers['cache-control'], 'private, no-store');
});

test('returns 404 when attempt is not owned, not finalized, or lacks the question', async (t) => {
  const app = buildApp(t, {
    attempts: {
      other: baseAttempt({ id: 'other', ownerToken: 'user:u2' }),
      draft: baseAttempt({ id: 'draft', status: 'in_progress' }),
      final: baseAttempt({ id: 'final' }),
    },
  });

  for (const payload of [
    { attemptId: 'other', questionId: 'q1' },
    { attemptId: 'draft', questionId: 'q1' },
    { attemptId: 'final', questionId: 'missing-q' },
  ]) {
    const res = await post(app, 'explain', payload);
    assert.equal(res.statusCode, 404);
    assert.equal(res.headers['cache-control'], 'private, no-store');
  }
});

test('returns 400 for empty or too long chat message', async (t) => {
  const app = buildApp(t);
  for (const message of ['', '   ', 'x'.repeat(501), 123]) {
    const res = await post(app, 'chat', {
      attemptId: 'a1',
      questionId: 'q1',
      message,
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.headers['cache-control'], 'private, no-store');
  }
});

test('returns 400 for bad vote body', async (t) => {
  const app = buildApp(t);
  for (const payload of [
    { attemptId: 'a1', questionId: 'q1' },
    { attemptId: 'a1', questionId: 'q1', explanationId: '', helpful: true },
    { attemptId: 'a1', questionId: 'q1', explanationId: 'e1', helpful: 'yes' },
  ]) {
    const res = await post(app, 'explanation-vote', payload);
    assert.equal(res.statusCode, 400);
    assert.equal(res.headers['cache-control'], 'private, no-store');
  }
});

test('sets Cache-Control private, no-store on success', async (t) => {
  const app = buildApp(t);
  const res = await post(app, 'chat', { attemptId: 'a1', questionId: 'q1' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'private, no-store');
  assert.deepEqual(res.json(), { messages: [], left: 5 });
});

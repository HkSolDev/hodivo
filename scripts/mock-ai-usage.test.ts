import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import Fastify from 'fastify';
import type { PrismaClient } from '../generated/prisma/index.js';
import type { AppAuth } from '../src/auth/auth.js';
import type { MockAiLimits } from '../src/lib/mock-ai/limits.js';
import { registerMockAiRoutes } from '../src/routes/mock-ai.js';

function buildApp(
  t: TestContext,
  userId: string | null,
  limits: MockAiLimits | null,
) {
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
  const app = Fastify({ logger: false });
  registerMockAiRoutes(app, {
    auth,
    primary: {} as PrismaClient,
    replica: {} as PrismaClient,
    generate: null,
    limits,
  });
  t.after(() => app.close());
  return app;
}

const getUsage = (app: ReturnType<typeof Fastify>) =>
  app.inject({ method: 'GET', url: '/api/mock-ai/usage' });

test('returns 401 when signed out', async (t) => {
  const app = buildApp(t, null, null);
  const res = await getUsage(app);
  assert.equal(res.statusCode, 401);
});

test('returns usage for the signed-in user without caching', async (t) => {
  const calls: string[] = [];
  const limits = {
    chatLeft: async (userId: string) => {
      calls.push(userId);
      return 7;
    },
  } as unknown as MockAiLimits;
  const app = buildApp(t, 'u1', limits);
  const res = await getUsage(app);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { left: 7, perDay: 20 });
  assert.deepEqual(calls, ['u1']);
  assert.equal(res.headers['cache-control'], 'private, no-store');
});

test('returns 503 when limits are unavailable', async (t) => {
  const throwingLimits = {
    chatLeft: async () => {
      throw new Error('unavailable');
    },
  } as unknown as MockAiLimits;
  for (const limits of [null, throwingLimits]) {
    const app = buildApp(t, 'u1', limits);
    const res = await getUsage(app);
    assert.equal(res.statusCode, 503);
  }
});

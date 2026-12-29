import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import { requireSession } from '../auth/require-session.js';
import { prisma, prismaRead } from '../db.js';
import {
  parsePracticeSetup,
  PracticeValidationError,
} from '../lib/mock-practice.js';
import {
  MockTestValidationError,
  NAT_MAX_LENGTH,
  type MockTestAnswer,
} from '../lib/mock-tests.js';
import { createMockTestDbAttemptStore } from '../lib/mock-test-db-attempts.js';

const PUBLIC_CACHE = 'public, max-age=60';
const SLUG_PATTERN = /^[a-z0-9-]{1,120}$/;

function isOptionId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= NAT_MAX_LENGTH
  );
}

function isAnswer(value: unknown): value is MockTestAnswer {
  return (
    value === null ||
    isOptionId(value) ||
    (Array.isArray(value) && value.length <= 32 && value.every(isOptionId))
  );
}

function normalizeRouteAnswer(value: unknown): MockTestAnswer | undefined {
  if (
    typeof value === 'string' &&
    value.length <= NAT_MAX_LENGTH &&
    value.trim().length === 0
  ) {
    return null;
  }
  return isAnswer(value) ? value : undefined;
}

function parseSubmitBody(body: unknown): {
  attemptId: string;
  answers: Record<string, MockTestAnswer>;
} | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  if (
    typeof record.attemptId !== 'string' ||
    record.attemptId.length === 0 ||
    record.attemptId.length > 120
  ) {
    return null;
  }
  const rawAnswers = record.answers;
  if (
    !rawAnswers ||
    typeof rawAnswers !== 'object' ||
    Array.isArray(rawAnswers)
  ) {
    return null;
  }
  const answers: Record<string, MockTestAnswer> = {};
  for (const [key, value] of Object.entries(
    rawAnswers as Record<string, unknown>,
  )) {
    const normalized = normalizeRouteAnswer(value);
    if (normalized === undefined) return null;
    answers[key] = normalized;
  }
  return { attemptId: record.attemptId, answers };
}

function parseAnswerBody(body: unknown): {
  attemptId: string;
  questionId: string;
  optionId: MockTestAnswer;
} | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  if (
    typeof record.attemptId !== 'string' ||
    record.attemptId.length === 0 ||
    record.attemptId.length > 120 ||
    typeof record.questionId !== 'string' ||
    record.questionId.length === 0 ||
    record.questionId.length > 120
  ) {
    return null;
  }
  const optionId = normalizeRouteAnswer(record.optionId);
  if (optionId === undefined) return null;
  return {
    attemptId: record.attemptId,
    questionId: record.questionId,
    optionId,
  };
}

function methodNotAllowed(reply: FastifyReply, allowed: string) {
  return reply
    .header('Allow', allowed)
    .code(405)
    .send({ error: 'Method Not Allowed' });
}

export function registerMockTestRoutes(
  app: FastifyInstance,
  auth: AppAuth | null = null,
  database?: typeof prisma,
  readDatabase?: typeof prismaRead,
  storeOverride?: ReturnType<typeof createMockTestDbAttemptStore>,
) {
  const replica = readDatabase ?? database ?? prismaRead;
  const readStore = storeOverride ?? createMockTestDbAttemptStore(replica);
  const writeStore =
    storeOverride ??
    createMockTestDbAttemptStore(database ?? prisma, { readDatabase: replica });
  const sessionGuard = auth
    ? requireSession(auth)
    : async (_request: FastifyRequest, reply: FastifyReply) =>
        reply.header('Cache-Control', 'no-store').code(503).send({
          error: 'Sign-in is temporarily unavailable. Please try again later.',
        });

  app.all('/api/mock-tests', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method !== 'GET') return methodNotAllowed(reply, 'GET');
    try {
      const exams = await readStore.getCatalogue();
      return reply.header('Cache-Control', PUBLIC_CACHE).send({ exams });
    } catch {
      return reply
        .code(503)
        .send({ error: 'Mock tests are temporarily unavailable.' });
    }
  });

  app.get(
    '/api/mock-tests/attempts',
    { preHandler: sessionGuard },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      if (!request.authUserId)
        return reply.code(401).send({ error: 'Please sign in again.' });
      try {
        const attempts = await readStore.listAttempts(
          `user:${request.authUserId}`,
        );
        return reply.send({ attempts });
      } catch {
        return reply
          .code(503)
          .send({ error: 'Could not load mock test attempts.' });
      }
    },
  );

  app.all<{ Params: { examKey: string } }>(
    '/api/mock-tests/:examKey',
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'GET') return methodNotAllowed(reply, 'GET');
      const { examKey } = request.params;
      if (!SLUG_PATTERN.test(examKey)) {
        return reply.code(404).send({ error: 'Exam not found.' });
      }
      try {
        const examPage = await readStore.getExamPage(examKey);
        if (!examPage)
          return reply.code(404).send({ error: 'Exam not found.' });
        return reply.header('Cache-Control', PUBLIC_CACHE).send(examPage);
      } catch {
        return reply
          .code(503)
          .send({ error: 'Mock tests are temporarily unavailable.' });
      }
    },
  );

  app.all<{ Params: { examKey: string; setSlug: string } }>(
    '/api/mock-tests/:examKey/:setSlug',
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'GET') return methodNotAllowed(reply, 'GET');
      const { examKey, setSlug } = request.params;
      if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
        return reply.code(404).send({ error: 'Mock test not found.' });
      }
      try {
        const set = await readStore.getSetForClient(examKey, setSlug);
        if (!set)
          return reply.code(404).send({ error: 'Mock test not found.' });
        return reply.header('Cache-Control', PUBLIC_CACHE).send(set);
      } catch {
        return reply
          .code(503)
          .send({ error: 'Mock tests are temporarily unavailable.' });
      }
    },
  );

  app.all<{ Params: { examKey: string; setSlug: string } }>(
    '/api/mock-tests/:examKey/:setSlug/start',
    { preHandler: sessionGuard },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'POST') return methodNotAllowed(reply, 'POST');
      const authUserId = request.authUserId;
      if (!authUserId) {
        return reply
          .code(401)
          .send({ error: 'Please sign in to start this test.' });
      }
      const { examKey, setSlug } = request.params;
      if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
        return reply.code(404).send({ error: 'Mock test not found.' });
      }
      const ownerToken = `user:${authUserId}`;
      // Optional body { sections, count, time } builds a practice session; see
      // docs/MOCK_TEST_DATA_CONTRACT.md. The Next proxy sends an absent body as ''.
      const hasSetup = request.body !== undefined && request.body !== '';
      try {
        const attempt = await writeStore.startAttempt({
          examKey,
          setSlug,
          ownerToken,
          setup: hasSetup ? parsePracticeSetup(request.body) : undefined,
        });
        if (!attempt) {
          return reply.code(404).send({ error: 'Mock test not found.' });
        }
        return reply.code(200).send(attempt);
      } catch (error) {
        if (error instanceof PracticeValidationError)
          return reply.code(400).send({ error: error.message });
        return reply.code(503).send({ error: 'Could not start mock test.' });
      }
    },
  );

  app.all<{ Params: { examKey: string; setSlug: string } }>(
    '/api/mock-tests/:examKey/:setSlug/answer',
    { preHandler: sessionGuard },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'POST') return methodNotAllowed(reply, 'POST');
      const authUserId = request.authUserId;
      if (!authUserId) {
        return reply.code(401).send({ error: 'Please sign in again.' });
      }
      const { examKey, setSlug } = request.params;
      if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
        return reply.code(404).send({ error: 'Mock test not found.' });
      }
      const parsed = parseAnswerBody(request.body);
      if (!parsed) {
        return reply.code(400).send({
          error: 'Expected attemptId, questionId, and optionId.',
        });
      }
      try {
        const saved = await writeStore.saveAnswer({
          attemptId: parsed.attemptId,
          ownerToken: `user:${authUserId}`,
          examKey,
          questionId: parsed.questionId,
          optionId: parsed.optionId,
        });
        if (!saved) {
          return reply.code(404).send({ error: 'Attempt not found.' });
        }
        return reply.code(200).send(saved);
      } catch (error) {
        if (error instanceof MockTestValidationError) {
          return reply.code(400).send({ error: error.message });
        }
        return reply.code(503).send({ error: 'Could not save answer.' });
      }
    },
  );

  app.all<{
    Params: { examKey: string; setSlug: string };
    Querystring: { attemptId?: string };
  }>(
    '/api/mock-tests/:examKey/:setSlug/attempt',
    { preHandler: sessionGuard },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'GET') return methodNotAllowed(reply, 'GET');
      const authUserId = request.authUserId;
      if (!authUserId) {
        return reply.code(401).send({ error: 'Please sign in again.' });
      }
      const { examKey, setSlug } = request.params;
      if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
        return reply.code(404).send({ error: 'Mock test not found.' });
      }
      const attemptId = request.query?.attemptId;
      if (!attemptId) {
        return reply.code(404).send({ error: 'Attempt not found.' });
      }
      try {
        const attempt = await readStore.resumeAttempt({
          attemptId,
          ownerToken: `user:${authUserId}`,
          examKey,
        });
        if (!attempt)
          return reply.code(404).send({ error: 'Attempt not found.' });
        return reply.code(200).send(attempt);
      } catch {
        return reply.code(503).send({ error: 'Could not load attempt.' });
      }
    },
  );

  app.all<{ Params: { examKey: string; setSlug: string } }>(
    '/api/mock-tests/:examKey/:setSlug/submit',
    { preHandler: sessionGuard },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'POST') return methodNotAllowed(reply, 'POST');
      const authUserId = request.authUserId;
      if (!authUserId) {
        return reply.code(401).send({ error: 'Please sign in again.' });
      }
      const { examKey, setSlug } = request.params;
      if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
        return reply.code(404).send({ error: 'Mock test not found.' });
      }
      const parsed = parseSubmitBody(request.body);
      if (!parsed) {
        return reply.code(400).send({
          error:
            'Expected a valid attemptId and an answers object mapping question IDs to options.',
        });
      }
      try {
        const scored = await writeStore.submitAttempt({
          attemptId: parsed.attemptId,
          ownerToken: `user:${authUserId}`,
          examKey,
          setSlug,
          answers: parsed.answers,
        });
        if (!scored) {
          return reply.code(404).send({
            error:
              'Attempt not found or expired for this practice set. Reload or start a fresh attempt.',
          });
        }
        return reply.code(200).send({
          attemptId: parsed.attemptId,
          ...scored,
        });
      } catch (error) {
        if (error instanceof MockTestValidationError) {
          return reply.code(400).send({ error: error.message });
        }
        return reply
          .code(503)
          .send({ error: 'Could not grade this practice set.' });
      }
    },
  );

  app.all<{ Params: { examKey: string; setSlug: string } }>(
    '/api/mock-tests/:examKey/:setSlug/retry',
    { preHandler: sessionGuard },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'POST') return methodNotAllowed(reply, 'POST');
      const authUserId = request.authUserId;
      if (!authUserId) {
        return reply.code(401).send({ error: 'Please sign in again.' });
      }
      const { examKey, setSlug } = request.params;
      if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
        return reply.code(404).send({ error: 'Mock test not found.' });
      }
      const body = request.body;
      const priorAttemptId =
        body && typeof body === 'object' && !Array.isArray(body)
          ? (body as Record<string, unknown>).priorAttemptId
          : undefined;
      if (typeof priorAttemptId !== 'string' || priorAttemptId.length === 0) {
        return reply.code(400).send({ error: 'Expected priorAttemptId.' });
      }
      try {
        const retry = await writeStore.startRetryFromAttempt({
          priorAttemptId,
          ownerToken: `user:${authUserId}`,
          examKey,
          setSlug,
        });
        if (!retry) {
          return reply.code(404).send({ error: 'Prior attempt not found.' });
        }
        return reply.code(200).send({
          attemptId: retry.attemptId,
          title: retry.title,
          questionIds: retry.questionIds,
        });
      } catch (error) {
        if (error instanceof MockTestValidationError) {
          return reply.code(400).send({ error: error.message });
        }
        return reply
          .code(503)
          .send({ error: 'Could not start retry attempt.' });
      }
    },
  );
}

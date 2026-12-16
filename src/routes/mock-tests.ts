import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { prisma, prismaRead } from '../db.js';
import { MockTestValidationError } from '../lib/mock-tests.js';
import {
  createMockTestDbAttemptStore,
  createMockTestOwnerToken,
  MOCK_TEST_OWNER_COOKIE,
  readMockTestOwnerToken,
} from '../lib/mock-test-db-attempts.js';

const SLUG_PATTERN = /^[a-z0-9-]{1,120}$/;

function isSecureRequest(
  request: FastifyRequest,
  env: NodeJS.ProcessEnv,
): boolean {
  const proto = request.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0]?.trim() === 'https') {
    return true;
  }
  return Boolean(env.SITE_URL?.startsWith('https://'));
}

function formatOwnerCookieHeader(token: string, secure: boolean): string {
  const parts = [
    `${MOCK_TEST_OWNER_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function parseSubmitBody(body: unknown): {
  attemptId: string;
  answers: Record<string, string | null>;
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
  const answers: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(
    rawAnswers as Record<string, unknown>,
  )) {
    if (value === null) {
      answers[key] = null;
    } else if (typeof value === 'string' && value.length <= 32) {
      answers[key] = value;
    } else {
      return null;
    }
  }
  return { attemptId: record.attemptId, answers };
}

function toWebRequest(request: FastifyRequest): Request {
  const headers = new Headers();
  if (typeof request.headers.cookie === 'string') {
    headers.set('cookie', request.headers.cookie);
  }
  return new Request('http://localhost', { headers });
}

function methodNotAllowed(reply: FastifyReply, allowed: string) {
  return reply
    .header('Allow', allowed)
    .code(405)
    .send({ error: 'Method Not Allowed' });
}

export function registerMockTestRoutes(
  app: FastifyInstance,
  database: typeof prisma = prisma,
  readDatabase: typeof prismaRead = database,
  env: NodeJS.ProcessEnv = process.env,
) {
  const readStore = createMockTestDbAttemptStore(readDatabase);
  const writeStore = createMockTestDbAttemptStore(database);

  app.all('/api/mock-tests', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method !== 'GET') return methodNotAllowed(reply, 'GET');
    try {
      const exams = await readStore.getCatalogue();
      return reply.code(200).send({ exams });
    } catch {
      return reply
        .code(503)
        .send({ error: 'Mock tests are temporarily unavailable.' });
    }
  });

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
        return reply.code(200).send(examPage);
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
        return reply.code(200).send(set);
      } catch {
        return reply
          .code(503)
          .send({ error: 'Mock tests are temporarily unavailable.' });
      }
    },
  );

  app.all<{ Params: { examKey: string; setSlug: string } }>(
    '/api/mock-tests/:examKey/:setSlug/start',
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'POST') return methodNotAllowed(reply, 'POST');
      const { examKey, setSlug } = request.params;
      if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
        return reply.code(404).send({ error: 'Mock test not found.' });
      }
      const existingOwnerToken = readMockTestOwnerToken(toWebRequest(request));
      const ownerToken = existingOwnerToken ?? createMockTestOwnerToken();
      try {
        const attempt = await writeStore.startAttempt({
          examKey,
          setSlug,
          ownerToken,
        });
        if (!attempt) {
          return reply.code(404).send({ error: 'Mock test not found.' });
        }
        if (!existingOwnerToken) {
          reply.header(
            'Set-Cookie',
            formatOwnerCookieHeader(ownerToken, isSecureRequest(request, env)),
          );
        }
        return reply.code(200).send({
          attemptId: attempt.attemptId,
          questionIds: attempt.questionIds,
          questions: attempt.questions,
        });
      } catch {
        return reply.code(503).send({ error: 'Could not start mock test.' });
      }
    },
  );

  app.all<{
    Params: { examKey: string; setSlug: string };
    Querystring: { attemptId?: string };
  }>('/api/mock-tests/:examKey/:setSlug/attempt', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method !== 'GET') return methodNotAllowed(reply, 'GET');
    const { examKey, setSlug } = request.params;
    if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
      return reply.code(404).send({ error: 'Mock test not found.' });
    }
    const attemptId = request.query?.attemptId;
    const ownerToken = readMockTestOwnerToken(toWebRequest(request));
    if (!attemptId || !ownerToken) {
      return reply.code(404).send({ error: 'Attempt not found.' });
    }
    try {
      const attempt = await readStore.resumeAttempt({
        attemptId,
        ownerToken,
        examKey,
      });
      if (!attempt)
        return reply.code(404).send({ error: 'Attempt not found.' });
      return reply.code(200).send(attempt);
    } catch {
      return reply.code(503).send({ error: 'Could not load attempt.' });
    }
  });

  app.all<{ Params: { examKey: string; setSlug: string } }>(
    '/api/mock-tests/:examKey/:setSlug/submit',
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'POST') return methodNotAllowed(reply, 'POST');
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
      const ownerToken = readMockTestOwnerToken(toWebRequest(request));
      if (!ownerToken) {
        return reply.code(404).send({
          error:
            'Attempt not found or expired for this practice set. Reload or start a fresh attempt.',
        });
      }
      try {
        const scored = await writeStore.submitAttempt({
          attemptId: parsed.attemptId,
          ownerToken,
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
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'POST') return methodNotAllowed(reply, 'POST');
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
      const ownerToken = readMockTestOwnerToken(toWebRequest(request));
      if (!ownerToken) {
        return reply.code(404).send({ error: 'Prior attempt not found.' });
      }
      try {
        const retry = await writeStore.startRetryFromAttempt({
          priorAttemptId,
          ownerToken,
          examKey,
          setSlug,
        });
        if (!retry) {
          return reply.code(404).send({ error: 'Prior attempt not found.' });
        }
        return reply.code(200).send({
          attemptId: retry.attemptId,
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

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import { requireSession } from '../auth/require-session.js';
import { prisma, prismaRead } from '../db.js';
import {
  parseStartSetup,
  PracticeValidationError,
} from '../lib/mock-practice.js';
import {
  MockTestValidationError,
  NAT_MAX_LENGTH,
  type MockTestAnswer,
} from '../lib/mock-tests.js';
import { createMockTestDbAttemptStore } from '../lib/mock-test-db-attempts.js';

const PUBLIC_CACHE = 'public, max-age=60';
const SLUG_PATTERN = /^[a-z0-9-]{1,200}$/;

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
  questionSeconds?: unknown;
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
  return {
    attemptId: record.attemptId,
    answers,
    questionSeconds: record.questionSeconds,
  };
}

function parseAnswerBody(body: unknown): {
  attemptId: string;
  questionId: string;
  optionId: MockTestAnswer;
  questionSeconds?: unknown;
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
    questionSeconds: record.questionSeconds,
  };
}

function parseMarkBody(body: unknown): {
  attemptId: string;
  questionId: string;
  marked: boolean;
  questionSeconds?: unknown;
} | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  if (
    typeof record.attemptId !== 'string' ||
    record.attemptId.length === 0 ||
    record.attemptId.length > 120 ||
    typeof record.questionId !== 'string' ||
    record.questionId.length === 0 ||
    record.questionId.length > 120 ||
    typeof record.marked !== 'boolean'
  ) {
    return null;
  }
  return {
    attemptId: record.attemptId,
    questionId: record.questionId,
    marked: record.marked,
    questionSeconds: record.questionSeconds,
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

  function catalogueRoute<Params>(
    path: string,
    load: (params: Params) => Promise<unknown>,
    missing = 'Mock test not found.',
  ) {
    app.all<{ Params: Params }>(path, async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.method !== 'GET') return methodNotAllowed(reply, 'GET');
      try {
        const result = await load(request.params as Params);
        if (!result) return reply.code(404).send({ error: missing });
        return reply.header('Cache-Control', PUBLIC_CACHE).send(result);
      } catch {
        return reply
          .code(503)
          .send({ error: 'Mock tests are temporarily unavailable.' });
      }
    });
  }

  catalogueRoute('/api/mock-tests', async () => ({
    exams: await readStore.getCatalogue(),
  }));

  // With ?examKey&setSlug: only that set's open attempts, and no progress.
  app.get<{ Querystring: { examKey?: unknown; setSlug?: unknown } }>(
    '/api/mock-tests/attempts',
    {
      preHandler: sessionGuard,
      onSend: async (_request, reply, payload) => {
        reply.header('Cache-Control', 'private, no-store');
        return payload;
      },
    },
    async (request, reply) => {
      if (!request.authUserId)
        return reply.code(401).send({ error: 'Please sign in again.' });
      const { examKey, setSlug } = request.query;
      const isSlug = (value: unknown): value is string =>
        typeof value === 'string' && SLUG_PATTERN.test(value);
      const filtered = examKey !== undefined || setSlug !== undefined;
      if (filtered && !(isSlug(examKey) && isSlug(setSlug)))
        return reply.code(400).send({ error: 'Invalid examKey or setSlug.' });
      try {
        const ownerToken = `user:${request.authUserId}`;
        if (isSlug(examKey) && isSlug(setSlug)) {
          const open = { examKey, setSlug };
          return reply.send({
            attempts: await readStore.listAttempts(ownerToken, open),
          });
        }
        const [attempts, progress] = await Promise.all([
          readStore.listAttempts(ownerToken),
          readStore.getProgress(ownerToken),
        ]);
        return reply.send({ attempts, progress });
      } catch {
        return reply
          .code(503)
          .send({ error: 'Could not load mock test attempts.' });
      }
    },
  );

  app.get<{ Params: { examKey: string } }>(
    '/api/mock-tests/:examKey/mistakes/count',
    { preHandler: sessionGuard },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      if (!request.authUserId)
        return reply.code(401).send({ error: 'Please sign in again.' });
      const { examKey } = request.params;
      try {
        const count = SLUG_PATTERN.test(examKey)
          ? await readStore.countMistakes(examKey, `user:${request.authUserId}`)
          : null;
        if (count === null)
          return reply.code(404).send({ error: 'Exam not found.' });
        return reply.send({ count });
      } catch {
        return reply.code(503).send({ error: 'Could not count mistakes.' });
      }
    },
  );

  catalogueRoute<{ examKey: string }>(
    '/api/mock-tests/:examKey',
    async ({ examKey }) =>
      SLUG_PATTERN.test(examKey) ? readStore.getExamPage(examKey) : null,
    'Exam not found.',
  );

  type SetParams = { examKey: string; setSlug: string };
  const setPath = '/api/mock-tests/:examKey/:setSlug';
  const validSet = ({ examKey, setSlug }: SetParams) =>
    SLUG_PATTERN.test(examKey) && SLUG_PATTERN.test(setSlug);
  catalogueRoute<SetParams>(setPath, async (params) =>
    validSet(params)
      ? readStore.getSetForClient(params.examKey, params.setSlug)
      : null,
  );

  type AttemptRequest = {
    Params: SetParams;
    Querystring: { attemptId?: string };
  };

  function attemptRoute(
    action: 'start' | 'answer' | 'mark' | 'attempt' | 'submit' | 'retry',
    unavailable: string,
    handler: (
      input: SetParams & { ownerToken: string },
      request: FastifyRequest<AttemptRequest>,
      reply: FastifyReply,
    ) => Promise<unknown>,
  ) {
    const method = action === 'attempt' ? 'GET' : 'POST';
    app.all<AttemptRequest>(
      `${setPath}/${action}`,
      { preHandler: sessionGuard },
      async (request, reply) => {
        reply.header('Cache-Control', 'no-store');
        if (request.method !== method) return methodNotAllowed(reply, method);
        const authUserId = request.authUserId;
        if (!authUserId) {
          const error =
            action === 'start'
              ? 'Please sign in to start this test.'
              : 'Please sign in again.';
          return reply.code(401).send({ error });
        }
        if (!validSet(request.params))
          return reply.code(404).send({ error: 'Mock test not found.' });
        const input = { ...request.params, ownerToken: `user:${authUserId}` };
        try {
          return await handler(input, request, reply);
        } catch (error) {
          if (
            (action === 'start' && error instanceof PracticeValidationError) ||
            (action !== 'start' &&
              action !== 'attempt' &&
              error instanceof MockTestValidationError)
          ) {
            return reply.code(400).send({ error: error.message });
          }
          return reply.code(503).send({ error: unavailable });
        }
      },
    );
  }

  attemptRoute(
    'start',
    'Could not start mock test.',
    async (input, request, reply) => {
      // The Next proxy sends an absent setup as ''.
      const hasSetup = request.body !== undefined && request.body !== '';
      const attempt = await writeStore.startAttempt({
        ...input,
        setup: hasSetup ? parseStartSetup(request.body) : undefined,
      });
      if (!attempt) {
        return reply.code(404).send({ error: 'Mock test not found.' });
      }
      return reply.code(200).send(attempt);
    },
  );

  attemptRoute(
    'answer',
    'Could not save answer.',
    async ({ examKey, ownerToken }, request, reply) => {
      const parsed = parseAnswerBody(request.body);
      if (!parsed) {
        return reply.code(400).send({
          error: 'Expected attemptId, questionId, and optionId.',
        });
      }

      const saved = await writeStore.saveAnswer({
        ...parsed,
        ownerToken,
        examKey,
      });
      if (!saved) {
        return reply.code(404).send({ error: 'Attempt not found.' });
      }
      return reply.code(200).send(saved);
    },
  );

  attemptRoute(
    'mark',
    'Could not save review mark.',
    async ({ examKey, ownerToken }, request, reply) => {
      const parsed = parseMarkBody(request.body);
      if (!parsed) {
        return reply.code(400).send({
          error: 'Expected attemptId, questionId, and marked.',
        });
      }

      const saved = await writeStore.saveMark({
        ...parsed,
        ownerToken,
        examKey,
      });
      if (!saved) {
        return reply.code(404).send({ error: 'Attempt not found.' });
      }
      return reply.code(200).send(saved);
    },
  );

  attemptRoute(
    'attempt',
    'Could not load attempt.',
    async ({ examKey, ownerToken }, request, reply) => {
      const attemptId = request.query?.attemptId;
      if (!attemptId) {
        return reply.code(404).send({ error: 'Attempt not found.' });
      }

      const attempt = await readStore.resumeAttempt({
        attemptId,
        ownerToken,
        examKey,
      });
      if (!attempt)
        return reply.code(404).send({ error: 'Attempt not found.' });
      return reply.code(200).send(attempt);
    },
  );

  attemptRoute(
    'submit',
    'Could not grade this practice set.',
    async (input, request, reply) => {
      const parsed = parseSubmitBody(request.body);
      if (!parsed) {
        return reply.code(400).send({
          error:
            'Expected a valid attemptId and an answers object mapping question IDs to options.',
        });
      }

      const scored = await writeStore.submitAttempt({ ...parsed, ...input });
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
    },
  );

  attemptRoute(
    'retry',
    'Could not start retry attempt.',
    async (input, request, reply) => {
      const body = request.body;
      const priorAttemptId =
        body && typeof body === 'object' && !Array.isArray(body)
          ? (body as Record<string, unknown>).priorAttemptId
          : undefined;
      if (typeof priorAttemptId !== 'string' || priorAttemptId.length === 0) {
        return reply.code(400).send({ error: 'Expected priorAttemptId.' });
      }
      const retry = await writeStore.startRetryFromAttempt({
        priorAttemptId,
        ...input,
      });
      if (!retry) {
        return reply.code(404).send({ error: 'Prior attempt not found.' });
      }
      return reply.code(200).send({
        attemptId: retry.attemptId,
        title: retry.title,
        questionIds: retry.questionIds,
      });
    },
  );
}

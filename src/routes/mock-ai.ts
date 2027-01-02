import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import { createSessionGuard } from '../auth/require-session.js';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { MAX_MESSAGE_LENGTH, createChat } from '../lib/mock-ai/chat.js';
import {
  createExplanations,
  type VoteReason,
} from '../lib/mock-ai/explanations.js';
import type { Generate } from '../lib/mock-ai/gemini.js';
import { CHAT_PER_DAY, type MockAiLimits } from '../lib/mock-ai/limits.js';
import {
  findReviewedQuestion,
  type ReviewedQuestion,
} from '../lib/mock-ai/question.js';

// POST /api/mock-tests/:examKey/:setSlug/{explain,explanation-vote,chat}
// Body always has attemptId and questionId. See docs/MOCK_AI_EXPLANATIONS.md.

type Body = Record<string, unknown>;

const id = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= 200
    ? value
    : null;

export function registerMockAiRoutes(
  app: FastifyInstance,
  deps: {
    auth: AppAuth | null;
    primary: PrismaClient;
    replica: PrismaClient;
    generate: Generate | null;
    limits: MockAiLimits | null;
  },
) {
  const { auth, primary, replica, generate, limits } = deps;
  const guard = createSessionGuard(auth);
  const services = limits && {
    explanations: createExplanations({ primary, replica, generate, limits }),
    chat: createChat({ primary, replica, generate, limits }),
  };

  type Services = NonNullable<typeof services>;

  // GET /api/mock-ai/usage: today's chat messages, shown on the profile.
  app.get(
    '/api/mock-ai/usage',
    { preHandler: guard },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const userId = request.authUserId;
      if (!userId)
        return reply.code(401).send({ error: 'Please sign in again.' });
      try {
        if (!limits) throw new Error('AI limits are not configured.');
        return { left: await limits.chatLeft(userId), perDay: CHAT_PER_DAY };
      } catch (error) {
        request.log.error({ err: error }, 'mock AI usage failed');
        return reply.code(503).send({ error: 'Not available right now.' });
      }
    },
  );

  function route(
    action: string,
    handle: (
      services: Services,
      reviewed: ReviewedQuestion,
      userId: string,
      body: Body,
      reply: FastifyReply,
    ) => Promise<unknown>,
  ) {
    app.post(
      `/api/mock-tests/:examKey/:setSlug/${action}`,
      { preHandler: guard },
      async (request: FastifyRequest, reply) => {
        reply.header('Cache-Control', 'private, no-store');
        const userId = request.authUserId;
        if (!userId)
          return reply.code(401).send({ error: 'Please sign in again.' });
        const body = (request.body ?? {}) as Body;
        const attemptId = id(body.attemptId);
        const questionId = id(body.questionId);
        if (!attemptId || !questionId)
          return reply
            .code(400)
            .send({ error: 'Expected attemptId and questionId.' });
        if (!services)
          return reply
            .code(503)
            .send({ error: 'Explanations are not available right now.' });
        try {
          const reviewed = await findReviewedQuestion(replica, {
            examKey: (request.params as { examKey: string }).examKey,
            attemptId,
            authUserId: userId,
            questionId,
          });
          // Also the moment just after submitting, before the replica has it.
          if (!reviewed)
            return reply.code(404).send({
              error: 'Submitted question not found. Try again in a moment.',
            });
          return await handle(services, reviewed, userId, body, reply);
        } catch (error) {
          request.log.error({ err: error }, 'mock AI request failed');
          return reply
            .code(503)
            .send({ error: 'Could not do that. Please try again.' });
        }
      },
    );
  }
  route('explain', ({ explanations }, reviewed, userId, body) => {
    const seen = Array.isArray(body.seen)
      ? body.seen.slice(-20).flatMap((value) => id(value) ?? [])
      : [];
    const language = body.language === 'hi' ? 'hi' : 'en';
    return explanations.explain(reviewed, userId, seen, language);
  });

  route(
    'explanation-vote',
    async ({ explanations }, reviewed, userId, body, reply) => {
      const explanationId = id(body.explanationId);
      if (!explanationId || typeof body.helpful !== 'boolean')
        return reply
          .code(400)
          .send({ error: 'Expected explanationId and helpful.' });
      const reason = ['wrong', 'hard', 'long'].includes(body.reason as string)
        ? (body.reason as VoteReason)
        : null;
      const result = await explanations.vote(reviewed, userId, {
        explanationId,
        helpful: body.helpful,
        reason,
      });
      return (
        result ?? reply.code(404).send({ error: 'Explanation not found.' })
      );
    },
  );

  // No message: returns the history and how many messages are left.
  route('chat', async ({ chat }, reviewed, userId, body, reply) => {
    if (body.message === undefined) return chat.history(reviewed, userId);
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > MAX_MESSAGE_LENGTH)
      return reply.code(400).send({
        error: `Write a message of up to ${MAX_MESSAGE_LENGTH} characters.`,
      });
    return chat.send(
      reviewed,
      userId,
      message,
      id(body.explanationId) ?? undefined,
    );
  });
}

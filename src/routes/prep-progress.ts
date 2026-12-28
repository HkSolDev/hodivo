import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { prisma } from '../db.js';
import {
  ProgressLimitError,
  saveProgress,
  type ProgressItem,
} from '../lib/prep-progress.js';

function validId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 128 &&
    /^[a-zA-Z0-9_-]+(?:[/:][a-zA-Z0-9_-]+)*$/.test(value)
  );
}

function validItem(value: unknown): value is ProgressItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    'courseId' in value &&
    validId(value.courseId) &&
    'itemId' in value &&
    validId(value.itemId)
  );
}

export function registerPrepProgressRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
  database: PrismaClient = prisma,
) {
  const write = { onRequest: createOriginGuard(auth) };
  app.register((routes, _options, done) => {
    routes.addHook('preHandler', createSessionGuard(auth));
    routes.setErrorHandler((error, request, reply) => {
      if (error instanceof ProgressLimitError)
        return reply
          .code(409)
          .send({ error: 'You can save up to 5000 study items.' });
      if (
        error instanceof Error &&
        'statusCode' in error &&
        typeof error.statusCode === 'number' &&
        error.statusCode < 500
      )
        throw error;
      request.log.error(
        { event: 'prep_progress_failed', reason: 'storage_error' },
        'Could not access study progress',
      );
      return reply.code(503).send({
        error: 'Study progress is temporarily unavailable. Please try again.',
      });
    });

    routes.get<{ Querystring: { courseId?: string } }>(
      '/api/progress',
      async (request, reply) => {
        const { courseId } = request.query;
        if (!validId(courseId))
          return reply.code(400).send({ error: 'Invalid course ID' });
        // The primary, like saved jobs: a lagging replica would undo a fresh tick.
        const items = await database.prepProgress.findMany({
          where: { authUserId: request.authUserId!, courseId },
          select: { itemId: true, done: true },
        });
        return { items };
      },
    );

    routes.put<{ Params: ProgressItem; Body: { done?: unknown } | null }>(
      '/api/progress/:courseId/:itemId',
      write,
      async (request, reply) => {
        if (
          !validItem(request.params) ||
          typeof request.body?.done !== 'boolean'
        )
          return reply
            .code(400)
            .send({ error: 'Invalid progress item or done flag' });
        return saveProgress(database, request.authUserId!, {
          ...request.params,
          done: request.body.done,
        });
      },
    );

    routes.post<{ Body: { items?: unknown } | null }>(
      '/api/progress/import',
      write,
      async (request, reply) => {
        const items = request.body?.items;
        if (
          !Array.isArray(items) ||
          items.length > 500 ||
          !items.every(validItem)
        )
          return reply
            .code(400)
            .send({ error: 'Expected up to 500 valid progress items' });
        return saveProgress(database, request.authUserId!, items);
      },
    );
    done();
  });
}

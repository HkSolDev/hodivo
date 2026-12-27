import type { FastifyInstance } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { prisma } from '../db.js';
import {
  getInterests,
  setInterests,
  type InterestDb,
  type InterestPrefs,
} from '../lib/interests.js';

const bodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['government', 'corporate'],
  properties: {
    government: { type: 'boolean' },
    corporate: { type: 'boolean' },
  },
} as const;

export function registerInterestsRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
  database: InterestDb = prisma,
): void {
  const sessionGuard = createSessionGuard(auth);
  const originGuard = createOriginGuard(auth);

  app.get(
    '/api/interests',
    { preHandler: sessionGuard },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const authUserId = request.authUserId;
      if (!authUserId) {
        return reply.code(401).send({ error: 'Please sign in again.' });
      }
      try {
        return reply.code(200).send(await getInterests(database, authUserId));
      } catch {
        request.log.error(
          { event: 'interests_read_failed', reason: 'storage_error' },
          'Email preferences read failed',
        );
        return reply.code(503).send({
          error: 'Could not load your email choices. Please try again.',
        });
      }
    },
  );

  app.put<{ Body: InterestPrefs }>(
    '/api/interests',
    {
      schema: { body: bodySchema },
      onRequest: originGuard,
      preHandler: sessionGuard,
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const authUserId = request.authUserId;
      if (!authUserId) {
        return reply.code(401).send({ error: 'Please sign in again.' });
      }
      try {
        return reply
          .code(200)
          .send(await setInterests(database, authUserId, request.body));
      } catch {
        request.log.error(
          { event: 'interests_write_failed', reason: 'storage_error' },
          'Email preferences write failed',
        );
        return reply.code(503).send({
          error: 'Could not save your email choices. Please try again.',
        });
      }
    },
  );
}

// Saved and applied jobs of the signed-in person.
import type { FastifyInstance } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { prisma } from '../db.js';
import { listTracking, setTracking } from '../lib/corporate-jobs/tracking.js';
import type { Marks } from '../lib/corporate-jobs/tracking.js';

export function registerCorporateTrackingRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
) {
  const preHandler = createSessionGuard(auth);

  app.get('/api/corporate/tracking', { preHandler }, async (request) => ({
    data: await listTracking(prisma, request.authUserId!),
  }));

  app.put<{ Params: { jobId: string }; Body: Marks }>(
    '/api/corporate/tracking/:jobId',
    {
      onRequest: createOriginGuard(auth),
      preHandler,
      schema: {
        params: {
          type: 'object',
          properties: {
            jobId: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,128}$' },
          },
        },
        body: {
          type: 'object',
          minProperties: 1,
          additionalProperties: false,
          properties: {
            saved: { type: 'boolean' },
            applied: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const result = await setTracking(
        prisma,
        request.authUserId!,
        request.params.jobId,
        request.body,
      );
      return result ?? reply.code(404).send({ error: 'Job not found' });
    },
  );
}

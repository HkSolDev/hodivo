import type { FastifyInstance } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { applyJobForUser, listAppliedJobs } from '../lib/applied-jobs.js';
import { JOB_ID_REGEX } from '../lib/saved-jobs.js';

export function registerAppliedJobsRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
): void {
  const sessionGuard = createSessionGuard(auth);
  const originGuard = createOriginGuard(auth);

  // GET /api/applied-jobs?page=1
  app.get<{ Querystring: { page?: string } }>(
    '/api/applied-jobs',
    {
      preHandler: sessionGuard,
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const authUserId = request.authUserId;
      if (!authUserId) {
        return reply.code(401).send({ error: 'Please sign in again.' });
      }

      const rawPage = request.query.page;
      let page = 1;
      if (rawPage !== undefined) {
        if (!/^[1-9]\d*$/.test(rawPage)) {
          return reply.code(400).send({
            error: 'page must be a positive integer between 1 and 10000',
          });
        }
        page = Number(rawPage);
        if (!Number.isSafeInteger(page) || page > 10_000) {
          return reply.code(400).send({
            error: 'page must be a positive integer between 1 and 10000',
          });
        }
      }

      try {
        const result = await listAppliedJobs(authUserId, page);
        return reply.code(200).send(result);
      } catch {
        request.log.error(
          { event: 'applied_jobs_list_failed', reason: 'storage_error' },
          'Failed to list applied jobs',
        );
        return reply.code(503).send({
          error: 'Applied jobs are temporarily unavailable. Please try again.',
        });
      }
    },
  );

  // PUT /api/applied-jobs/:jobId
  app.put<{ Params: { jobId: string } }>(
    '/api/applied-jobs/:jobId',
    {
      onRequest: originGuard,
      preHandler: sessionGuard,
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const authUserId = request.authUserId;
      if (!authUserId) {
        return reply.code(401).send({ error: 'Please sign in again.' });
      }

      const jobId = request.params.jobId;
      if (!JOB_ID_REGEX.test(jobId)) {
        return reply.code(400).send({ error: 'Invalid job ID' });
      }

      try {
        const result = await applyJobForUser(authUserId, jobId);
        if (!result.ok) {
          return reply.code(result.status).send({ error: result.error });
        }
        return reply.code(200).send({
          applied: true,
          appliedAt: result.appliedAt,
        });
      } catch {
        request.log.error(
          { event: 'apply_job_failed', reason: 'storage_error' },
          'Failed to apply job',
        );
        return reply.code(503).send({
          error: 'We could not mark this job as applied. Please try again.',
        });
      }
    },
  );
}

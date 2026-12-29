// Admin job edit: HTTP only.
// Files: this file, src/lib/job-edit-fields.ts (rules), src/lib/job-edit.ts (write).
// Spec: docs/ADMIN_JOB_EDIT_API.md
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Prisma } from '../../generated/prisma/index.js';
import {
  ingestTokenVerifier,
  requireIngestToken,
} from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import { parseJobEdit } from '../lib/job-edit-fields.js';
import { editJob } from '../lib/job-edit.js';
import { ImportRequestError } from '../lib/researched-jobs-validation.js';
import { publishPendingSourceOutbox } from '../lib/sync-outbox.js';
import type { ImportJobsRouteDeps } from './import-jobs.js';

export function registerAdminJobRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  deps?: ImportJobsRouteDeps,
): void {
  // Its own token: this can rewrite any live job, which the upload token must not.
  const guard = requireIngestToken({
    INGEST_TOKEN: env.JOB_EDIT_TOKEN,
    INGEST_TOKEN_FILE: env.JOB_EDIT_TOKEN_FILE,
  });
  // Checked on the request, so a value reused through a token file is caught too.
  const isUploadToken = ingestTokenVerifier(env);
  const refuseUploadToken = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    if (isUploadToken?.(request.headers.authorization))
      return reply.code(503).send({ error: 'Job editing is unavailable.' });
  };

  app.patch<{ Params: { slug: string } }>(
    '/api/admin/jobs/:slug',
    { onRequest: [guard, refuseUploadToken] },
    async (request, reply) => {
      const database = deps?.database ?? prisma;
      try {
        const { sourceId, ...result } = await editJob(
          database,
          request.params.slug,
          parseJobEdit(request.body),
        );
        if (!result.dryRun && Object.keys(result.changed).length > 0) {
          // The old values here are the only history: there is no audit table.
          request.log.info(
            {
              event: 'job_edited',
              slug: result.slug,
              sourceId,
              reason: (request.body as { reason: string }).reason,
              changed: result.changed,
            },
            'Job edited',
          );
          await publishPendingSourceOutbox({
            database,
            env,
            publishEvents: deps?.publishEvents,
          }).catch(() => undefined);
        }
        return reply.code(200).send(result);
      } catch (error) {
        if (error instanceof ImportRequestError)
          return reply.code(error.statusCode).send({ error: error.message });
        // Another write won the Serializable race.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2034'
        )
          return reply
            .code(409)
            .send({ error: 'The job changed. Run a dry run again.' });
        request.log.error(
          { event: 'job_edit_failed', reason: 'storage_error' },
          'Job edit failed',
        );
        return reply.code(500).send({ error: 'Failed to edit the job.' });
      }
    },
  );
}

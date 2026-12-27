// The door the automation sends corporate jobs through.
import type { FastifyInstance } from 'fastify';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import { parseCorporateJob } from '../lib/corporate-jobs/parse-job.js';
import type { ParsedCorporateJob } from '../lib/corporate-jobs/parse-job.js';
import { saveCorporateJob } from '../lib/corporate-jobs/save-job.js';
import type { SaveResult } from '../lib/corporate-jobs/save-job.js';
import { publishPendingOutbox } from '../lib/sync-outbox.js';

const body = {
  type: 'object',
  required: ['jobs'],
  additionalProperties: false,
  properties: {
    jobs: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: { type: 'object' },
    },
  },
};

export function registerCorporateIngestRoute(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv,
  save: (job: ParsedCorporateJob) => Promise<SaveResult> = async (job) =>
    saveCorporateJob(prisma, job),
) {
  app.post<{ Body: { jobs: unknown[] } }>(
    '/api/internal/corporate-jobs',
    { schema: { body }, onRequest: requireIngestToken(env) },
    async (request) => {
      const results = [];
      let changed = false;
      // One at a time, each in its own transaction: a bad job never takes the
      // rest of the batch down.
      for (const [index, input] of request.body.jobs.entries()) {
        const parsed = parseCorporateJob(input);
        if (!parsed.ok) {
          results.push({ index, outcome: 'rejected', errors: parsed.errors });
          continue;
        }
        try {
          const result = await save(parsed.job);
          changed ||= result.outcome !== 'rejected';
          results.push({ index, ...result });
        } catch {
          request.log.error(
            { event: 'corporate_job_save_failed', index },
            'Corporate job save failed',
          );
          results.push({ index, outcome: 'failed' });
        }
      }
      // If Redis is down the events stay pending in the database for later.
      if (changed) {
        await publishPendingOutbox({
          env,
          entityTypes: ['CORPORATE_COMPANY'],
        }).catch(() => undefined);
      }
      return { results };
    },
  );
}

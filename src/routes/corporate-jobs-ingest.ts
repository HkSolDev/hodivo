// The door the automation sends corporate jobs through.
import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { registerBatchRoute } from '../lib/corporate-jobs/batch-route.js';
import { closeCorporateJob } from '../lib/corporate-jobs/close-job.js';
import { parseCorporateJob } from '../lib/corporate-jobs/parse-job.js';
import type { ParsedCorporateJob } from '../lib/corporate-jobs/parse-job.js';
import { saveCorporateJob } from '../lib/corporate-jobs/save-job.js';
import type { SaveResult } from '../lib/corporate-jobs/save-job.js';

export function registerCorporateIngestRoute(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv,
  save: (job: ParsedCorporateJob) => Promise<SaveResult> = async (job) =>
    saveCorporateJob(prisma, job),
  close: (slug: string) => Promise<SaveResult> = async (slug) =>
    closeCorporateJob(prisma, slug),
) {
  registerBatchRoute(app, env, {
    url: '/api/internal/corporate-jobs',
    key: 'jobs',
    parse: (input) => {
      const parsed = parseCorporateJob(input);
      return parsed.ok ? { ok: true, value: parsed.job } : parsed;
    },
    save,
    entityType: 'CORPORATE_COMPANY',
  });

  // Jobs the automation found closed at the employer.
  registerBatchRoute(app, env, {
    url: '/api/internal/corporate-jobs/gone',
    key: 'jobs',
    parse: (input) => {
      const { slug } = (input ?? {}) as { slug?: unknown };
      return typeof slug === 'string' && slug
        ? { ok: true, value: slug }
        : { ok: false, errors: ['slug'] };
    },
    save: close,
    entityType: 'CORPORATE_COMPANY',
  });
}

import type { FastifyReply } from 'fastify';
import { normalizeJobLocations } from '../lib/public-job-presentation.js';
import { getPublicJob } from '../lib/public-jobs.js';

function withNormalizedLocations<T>(job: T): T {
  if (!job || typeof job !== 'object' || Array.isArray(job)) return job;
  const record = job as Record<string, unknown>;
  const reviewed = record.reviewedDetails;
  if (!reviewed || typeof reviewed !== 'object' || Array.isArray(reviewed)) {
    return job;
  }
  const reviewedRecord = reviewed as Record<string, unknown>;
  return {
    ...record,
    reviewedDetails: {
      ...reviewedRecord,
      locations: normalizeJobLocations(reviewedRecord.locations),
    },
  } as T;
}

export async function handleJobDetail(
  id: string,
  reply: FastifyReply,
  database?: Parameters<typeof getPublicJob>[1],
  read = getPublicJob,
) {
  reply.header('Cache-Control', 'no-store');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    return reply.code(404).send({ error: 'Not Found' });
  }
  try {
    const job = await read(id, database);
    if (!job) return reply.code(404).send({ error: 'Not Found' });
    return reply.send(withNormalizedLocations(job));
  } catch {
    return reply.code(503).send({
      error: 'Job details are temporarily unavailable. Please try again.',
    });
  }
}

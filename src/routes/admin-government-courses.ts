import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { governmentPrepErrors } from '../../lib/prep/government.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import {
  readGovernmentUpload,
  saveGovernmentCourse,
  type GovernmentCourseUpload,
} from '../lib/government-prep.js';
import { createMockTestDbAttemptStore } from '../lib/mock-test-db-attempts.js';
import { publishPendingOutbox } from '../lib/sync-outbox.js';

// Practice links are checked against the questions in the database, the same
// bank the course page counts from.
async function practiceIds(database: PrismaClient, examKey: unknown) {
  const page =
    typeof examKey === 'string'
      ? await createMockTestDbAttemptStore(database).getExamPage(examKey)
      : null;
  return new Set(
    page
      ? [
          ...page.sections.map((section) => section.sectionId),
          ...page.topics.map((t) => `${t.sectionId}--${t.topicId}`),
        ]
      : [],
  );
}

type Params = { Params: { id: string } };
const PATH = '/api/admin/government-courses/:id';
// The largest course is about 100 KB; this leaves room without being open-ended.
const BODY_LIMIT = 2 * 1024 * 1024;

export function registerGovernmentCourseRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  database: PrismaClient = prisma,
): void {
  const onRequest = requireIngestToken(env);

  // One stored course as JSON, read from the primary so an edit starts current.
  app.get<Params>(PATH, { onRequest }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const upload = await readGovernmentUpload(database, request.params.id);
    return upload ?? reply.code(404).send({ error: 'Course not found.' });
  });

  // Adds the course, or replaces it if the id exists. Body: { names, course },
  // plus the `version` from GET when the course already exists.
  app.put<Params>(
    PATH,
    { onRequest, bodyLimit: BODY_LIMIT },
    async (request, reply) => {
      const body = (request.body ?? {}) as Partial<GovernmentCourseUpload>;
      const practice = await practiceIds(
        database,
        body.course?.practiceExamKey,
      );
      const errors = governmentPrepErrors(
        { names: body.names, tracks: body.course ? [body.course] : [] },
        practice,
      );
      if (!errors.length && body.course?.id !== request.params.id)
        errors.push('course id does not match the address');
      if (errors.length)
        return reply.code(400).send({ error: 'Invalid course.', errors });
      const saved = await saveGovernmentCourse(
        database,
        body as GovernmentCourseUpload,
      );
      if ('refused' in saved)
        return reply.code(409).send({ error: saved.refused });
      // Failed publication leaves the committed outbox row pending for retry.
      await publishPendingOutbox({
        database,
        env,
        entityTypes: ['GOVERNMENT_PREP'],
      }).catch(() => undefined);
      return saved;
    },
  );
}

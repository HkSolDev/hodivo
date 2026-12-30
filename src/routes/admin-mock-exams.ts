import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import type { ExamFields } from '../lib/mock-exam-fields.js';
import {
  adminExamErrors,
  readAdminExam,
  saveAdminExam,
} from '../lib/mock-test-store/exam-records.js';
import { publishPendingOutbox } from '../lib/sync-outbox.js';

type Params = { Params: { examKey: string } };
const PATH = '/api/admin/mock-exams/:examKey';
const SLUG_RE = /^[a-z0-9-]{1,120}$/;

export function registerAdminMockExamRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  database: PrismaClient = prisma,
): void {
  const onRequest = requireIngestToken(env);

  // One stored exam row and its `version`, read from the primary. 404 if the
  // exam has no row yet, even when the site shows it from the code fallback.
  app.get<Params>(PATH, { onRequest }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const exam = await readAdminExam(database, request.params.examKey);
    return exam ?? reply.code(404).send({ error: 'Exam not found.' });
  });

  // Adds the row, or replaces it with the `version` from GET (else 409). The
  // whole row is replaced: an omitted blockSubjects is cleared.
  app.put<Params>(PATH, { onRequest }, async (request, reply) => {
    const { examKey } = request.params;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const errors = adminExamErrors(body);
    if (!SLUG_RE.test(examKey)) errors.push('examKey must be a slug');
    if (errors.length)
      return reply.code(400).send({ error: 'Invalid exam.', errors });
    const saved = await saveAdminExam(
      database,
      examKey,
      body as unknown as ExamFields & { version?: string },
    );
    if (!saved)
      return reply
        .code(409)
        .send({ error: 'The exam changed. GET it again before saving.' });
    // Failed publication leaves the committed outbox row pending for retry.
    await publishPendingOutbox({
      database,
      env,
      entityTypes: ['MOCK_TEST_SET'],
    }).catch(() => undefined);
    return saved;
  });
}

import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { governmentPrepErrors } from '../../lib/prep/government.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import {
  importGovernmentPrep,
  type GovernmentPrepFile,
} from '../lib/government-prep.js';
import { loadCuratedPaperFixtures } from '../lib/mock-test-importer.js';
import { publishPendingOutbox } from '../lib/sync-outbox.js';

function practiceBank() {
  const bank = new Map<string, Set<string>>();
  for (const { exam, questions } of loadCuratedPaperFixtures()) {
    const ids = bank.get(exam.examKey) ?? new Set<string>();
    for (const { sectionId, topicId } of questions) {
      ids.add(sectionId);
      if (topicId) ids.add(`${sectionId}--${topicId}`);
    }
    bank.set(exam.examKey, ids);
  }
  return bank;
}

export function registerImportGovernmentPrepRoute(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  database: PrismaClient = prisma,
): void {
  app.post(
    '/api/admin/import-government-prep',
    { onRequest: requireIngestToken(env) },
    async (request, reply) => {
      const bank = practiceBank();
      const errors = governmentPrepErrors(
        request.body,
        (exam) => bank.get(exam ?? '') ?? new Set<string>(),
      );
      if (errors.length)
        return reply
          .code(400)
          .send({ error: 'Invalid government preparation catalogue.', errors });
      const counts = await importGovernmentPrep(
        database,
        request.body as GovernmentPrepFile,
      );
      // Failed publication leaves the committed outbox row pending for retry.
      await publishPendingOutbox({
        database,
        env,
        entityTypes: ['GOVERNMENT_PREP'],
      }).catch(() => undefined);
      return reply.send(counts);
    },
  );
}

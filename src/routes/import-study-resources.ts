import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import { AMAZON_ASSOCIATES_TAG } from '../lib/affiliate-recommendations.js';
import { ImportRequestError } from '../lib/researched-jobs-validation.js';
import { saveStudyRecommendation } from '../lib/study-resource-importer.js';
import {
  extractStudyRecommendations,
  validateStudyRecommendation,
} from '../lib/study-resource-validation.js';
import { publishPendingOutbox } from '../lib/sync-outbox.js';

export function registerImportStudyResourcesRoute(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  database: PrismaClient = prisma,
): void {
  app.post(
    '/api/admin/import-study-resources',
    { onRequest: requireIngestToken(env) },
    async (request, reply) => {
      let items: unknown[];
      try {
        items = extractStudyRecommendations(request.body);
      } catch (error) {
        if (!(error instanceof ImportRequestError)) throw error;
        return reply.code(error.statusCode).send({ error: error.message });
      }

      const amazonTag =
        env.AMAZON_ASSOCIATES_TAG?.trim() || AMAZON_ASSOCIATES_TAG;
      const results = [];
      // One at a time: two books in a batch may share a row.
      for (const [itemIndex, item] of items.entries()) {
        try {
          const saved = await saveStudyRecommendation(
            database,
            validateStudyRecommendation(item),
            amazonTag,
          );
          results.push({ itemIndex, status: 'SAVED', ...saved });
        } catch (error) {
          const known = error instanceof ImportRequestError;
          if (!known) {
            request.log.error(
              { event: 'import_study_resource_failed', itemIndex },
              'Study resource import failed',
            );
          }
          results.push({
            itemIndex,
            status: 'FAILED',
            error: known ? error.message : 'Could not save this item.',
          });
        }
      }
      // A failed publish stays pending in the outbox and is retried later.
      await publishPendingOutbox({
        database,
        env,
        entityTypes: ['SOURCE'],
      }).catch(() => undefined);
      const failed = results.filter((r) => r.status === 'FAILED').length;
      return reply.send({
        succeeded: results.length - failed,
        failed,
        items: results,
      });
    },
  );
}

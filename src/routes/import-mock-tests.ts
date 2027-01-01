import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma, prismaRead } from '../db.js';
import {
  importCuratedPaperPayload,
  MockTestImportValidationError,
  validateCuratedPaperImportPayload,
  type CuratedPaperImportPayload,
  type CuratedPaperImportResult,
} from '../lib/mock-test-importer.js';
import { notifyMockTestsRevalidated } from '../lib/notify-jobs-revalidation.js';
import { publishPendingOutbox } from '../lib/sync-outbox.js';
import {
  importTranslations,
  TranslationValidationError,
  validateTranslationPayload,
  type TranslationImportPayload,
} from '../lib/mock-translation-import.js';

export interface ImportMockTestsRouteDeps {
  database?: PrismaClient;
  slaveDatabase?: PrismaClient | null;
  importMockTestPaperFn?: (
    targetName: 'primary' | 'slave',
    database: PrismaClient,
    payload: CuratedPaperImportPayload,
  ) => Promise<CuratedPaperImportResult>;
}

export function registerImportMockTestsRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  deps?: ImportMockTestsRouteDeps,
): void {
  const tokenGuard = requireIngestToken(env);
  const primaryDb = deps?.database ?? prisma;
  const slaveDb =
    deps?.slaveDatabase !== undefined
      ? deps.slaveDatabase
      : deps?.importMockTestPaperFn
        ? primaryDb
        : prismaRead !== prisma
          ? prismaRead
          : null;
  const runImport =
    deps?.importMockTestPaperFn ??
    ((targetName, db, payload) =>
      importCuratedPaperPayload(db, payload, {
        createExam: targetName === 'primary',
      }));

  app.post(
    '/api/admin/import-mock-tests',
    { onRequest: tokenGuard },
    async (request, reply) => {
      let payload: CuratedPaperImportPayload;
      try {
        payload = validateCuratedPaperImportPayload(request.body);
      } catch (error) {
        if (error instanceof MockTestImportValidationError) {
          return reply.code(400).send({ error: error.message });
        }
        throw error;
      }

      try {
        const primaryResult = await runImport('primary', primaryDb, payload);
        const results: Array<
          CuratedPaperImportResult & { target: 'primary' | 'slave' }
        > = [{ target: 'primary', ...primaryResult }];
        if (slaveDb) {
          const slaveResult = await runImport('slave', slaveDb, payload);
          results.push({ target: 'slave', ...slaveResult });
        }
        await publishPendingOutbox({
          database: primaryDb,
          env,
          entityTypes: ['MOCK_TEST_SET'],
        }).catch(() => undefined);
        await notifyMockTestsRevalidated(env, {
          examKey: payload.paper.exam.examKey,
        });
        return reply.code(200).send({ status: 'ok', results });
      } catch (error) {
        if (error instanceof MockTestImportValidationError) {
          return reply.code(400).send({ error: error.message });
        }
        request.log.error(
          { event: 'import_mock_tests_failed', reason: 'storage_error' },
          'Mock test import failed',
        );
        return reply
          .code(500)
          .send({ error: 'Failed to import mock test paper.' });
      }
    },
  );

  // Saves another language for questions already imported.
  app.post(
    '/api/admin/mock-translations',
    { onRequest: tokenGuard },
    async (request, reply) => {
      let payload: TranslationImportPayload;
      try {
        payload = validateTranslationPayload(request.body);
      } catch (error) {
        if (error instanceof TranslationValidationError) {
          return reply.code(400).send({ error: error.message });
        }
        throw error;
      }
      const result = await importTranslations(primaryDb, payload);
      // Listed separately so a replica that fell behind is not silent.
      const replica = slaveDb
        ? await importTranslations(slaveDb, payload)
        : undefined;
      return reply.code(200).send({ status: 'ok', ...result, replica });
    },
  );
}

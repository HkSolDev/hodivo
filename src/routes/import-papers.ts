import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import { runIdempotentPaperBatchImport } from '../lib/exam-papers-importer.js';
import {
  ImportRequestError,
  isRecord,
} from '../lib/researched-jobs-validation.js';
import type { SyncEvent } from '../lib/sync-queue.js';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export interface ImportPapersRouteDeps {
  database?: PrismaClient;
  publishEvents?: (
    events: readonly SyncEvent[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
}

function extractIdempotencyKey(
  headerValue: string | string[] | undefined,
  body: unknown,
): string | null {
  const rawHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const headerKey = typeof rawHeader === 'string' ? rawHeader.trim() : '';
  const bodyKey =
    isRecord(body) && typeof body.idempotencyKey === 'string'
      ? body.idempotencyKey.trim()
      : '';

  if (headerKey && bodyKey && headerKey !== bodyKey) {
    throw new ImportRequestError(
      400,
      'Idempotency-Key header and body.idempotencyKey must match when both are supplied.',
    );
  }

  const key = headerKey || bodyKey;
  if (!key || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    return null;
  }
  return key;
}

export function registerImportPapersRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  deps?: ImportPapersRouteDeps,
): void {
  const tokenGuard = requireIngestToken(env);

  app.post(
    '/api/admin/import-papers',
    { onRequest: tokenGuard },
    async (request, reply) => {
      let idempotencyKey: string | null;
      try {
        idempotencyKey = extractIdempotencyKey(
          request.headers['idempotency-key'],
          request.body,
        );
      } catch (error) {
        if (error instanceof ImportRequestError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      }

      if (!idempotencyKey) {
        return reply.code(400).send({
          error:
            'Idempotency-Key header is required (1-128 chars: letters, digits, ., _, :, -).',
        });
      }

      try {
        const result = await runIdempotentPaperBatchImport({
          idempotencyKey,
          body: request.body,
          database: deps?.database ?? prisma,
          env,
          publishEvents: deps?.publishEvents,
        });
        return reply.code(200).send(result);
      } catch (error) {
        if (error instanceof ImportRequestError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        request.log.error(
          { event: 'import_papers_failed', reason: 'storage_error' },
          'Batch paper import failed',
        );
        return reply.code(500).send({ error: 'Failed to import paper batch.' });
      }
    },
  );
}

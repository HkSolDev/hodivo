import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import {
  DEFAULT_OUTBOX_BATCH_LIMIT,
  MAX_OUTBOX_BATCH_LIMIT,
  publishPendingSourceOutbox,
} from '../lib/sync-outbox.js';
import type { SyncEvent } from '../lib/sync-queue.js';

export interface SyncRetryRouteDeps {
  database?: Pick<PrismaClient, 'syncOutbox'>;
  publishEvents?: (
    events: readonly SyncEvent[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
}

export function registerSyncRetryRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  deps?: SyncRetryRouteDeps,
): void {
  const tokenGuard = requireIngestToken(env);

  app.post(
    '/api/admin/sync/retry',
    { onRequest: tokenGuard },
    async (request, reply) => {
      const body = request.body;
      if (
        body !== undefined &&
        body !== null &&
        (typeof body !== 'object' || Array.isArray(body))
      ) {
        return reply.code(400).send({
          error: 'Request body must be a JSON object when supplied.',
        });
      }

      const rawLimit =
        body && typeof body === 'object' && 'limit' in body
          ? (body as { limit?: unknown }).limit
          : undefined;
      if (rawLimit !== undefined) {
        if (
          typeof rawLimit !== 'number' ||
          !Number.isInteger(rawLimit) ||
          rawLimit < 1 ||
          rawLimit > MAX_OUTBOX_BATCH_LIMIT
        ) {
          return reply.code(400).send({
            error: `limit must be an integer between 1 and ${MAX_OUTBOX_BATCH_LIMIT}.`,
          });
        }
      }

      try {
        const result = await publishPendingSourceOutbox({
          database: deps?.database ?? prisma,
          env,
          limit:
            typeof rawLimit === 'number'
              ? rawLimit
              : DEFAULT_OUTBOX_BATCH_LIMIT,
          publishEvents: deps?.publishEvents,
        });

        if (!result.synced && result.selected > 0) {
          return reply.code(503).send({
            error: 'Sync stream unavailable; unconfirmed entries stay pending.',
            status: 'pending_retry',
            ...result,
          });
        }

        return reply.code(200).send({
          status: 'sent_to_redis',
          ...result,
        });
      } catch {
        request.log.error(
          { event: 'sync_retry_failed', reason: 'outbox_error' },
          'Sync retry failed',
        );
        return reply.code(500).send({ error: 'Sync retry failed.' });
      }
    },
  );
}

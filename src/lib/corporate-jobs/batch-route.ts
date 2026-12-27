// One internal batch endpoint, shared by jobs and videos.
import type { FastifyInstance } from 'fastify';
import { requireIngestToken } from '../../auth/require-ingest-token.js';
import { publishPendingOutbox } from '../sync-outbox.js';
import type { OutboxEntityType } from '../sync-outbox.js';
import type { SaveResult } from './save-job.js';

type Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export async function publishCorporateChanges(
  env: NodeJS.ProcessEnv,
  entityType: OutboxEntityType,
  publish = publishPendingOutbox,
) {
  // A shared video can queue more roles than one batch. Leave failures pending for retry.
  // Bounded so a request always ends; the rest goes out with the next write.
  for (let round = 0; round < 20; round += 1) {
    const batch = await publish({ env, entityTypes: [entityType] }).catch(
      () => undefined,
    );
    if (!batch?.synced || !batch.markedSent || !batch.remainingPending) return;
  }
}

export function registerBatchRoute<T>(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv,
  options: {
    url: string;
    key: string;
    parse: (input: unknown) => Parsed<T>;
    save: (value: T) => Promise<SaveResult>;
    entityType: OutboxEntityType;
  },
) {
  const { url, key, parse, save, entityType } = options;
  const body = {
    type: 'object',
    required: [key],
    additionalProperties: false,
    properties: {
      [key]: {
        type: 'array',
        minItems: 1,
        maxItems: 100,
        items: { type: 'object' },
      },
    },
  };

  app.post<{ Body: Record<string, unknown[]> }>(
    url,
    { schema: { body }, onRequest: requireIngestToken(env) },
    async (request) => {
      const results = [];
      let changed = false;
      // One at a time, each in its own transaction: a bad item never takes the
      // rest of the batch down.
      for (const [index, input] of request.body[key].entries()) {
        const parsed = parse(input);
        if (!parsed.ok) {
          results.push({ index, outcome: 'rejected', errors: parsed.errors });
          continue;
        }
        try {
          const result = await save(parsed.value);
          changed ||= result.outcome !== 'rejected';
          results.push({ index, ...result });
        } catch {
          request.log.error(
            { event: 'corporate_save_failed', url, index },
            'Corporate save failed',
          );
          results.push({ index, outcome: 'failed' });
        }
      }
      if (changed) await publishCorporateChanges(env, entityType);
      return { results };
    },
  );
}

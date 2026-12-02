import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import {
  publishConfirmedSyncEvents,
  sourceSyncEvent,
  type SyncEvent,
} from './sync-queue.js';

export const DEFAULT_OUTBOX_BATCH_LIMIT = 100;
export const MAX_OUTBOX_BATCH_LIMIT = 500;

export type OutboxTxClient = Pick<Prisma.TransactionClient, 'syncOutbox'>;

export interface OutboxPublishResult {
  synced: boolean;
  selected: number;
  distinctSources: number;
  markedSent: number;
  remainingPending: number;
}

/**
 * Records a pending SOURCE sync event inside the caller's Neon transaction.
 * Keeping this in the same transaction guarantees the outbox record commits
 * or rolls back atomically with the job mutation, independent of Redis.
 */
export async function recordSourceSyncOutbox(
  db: OutboxTxClient,
  sourceId: string,
) {
  return db.syncOutbox.create({
    data: {
      entityType: 'SOURCE',
      entityId: sourceId,
      status: 'PENDING',
    },
  });
}

/**
 * Publishes a bounded batch of pending SOURCE outbox entries to hodivo:sync:v1,
 * grouping selected rows by sourceId and marking only those selected rows as
 * SENT after Redis confirms their XADD. Concurrent edits retain their own rows.
 */
export async function publishPendingSourceOutbox(options?: {
  database?: Pick<PrismaClient, 'syncOutbox'>;
  env?: NodeJS.ProcessEnv;
  limit?: number;
  publishEvents?: (
    events: readonly SyncEvent[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
}): Promise<OutboxPublishResult> {
  const database = options?.database ?? prisma;
  const env = options?.env ?? process.env;
  const requestedLimit = options?.limit ?? DEFAULT_OUTBOX_BATCH_LIMIT;
  const boundedLimit = Math.max(
    1,
    Math.min(MAX_OUTBOX_BATCH_LIMIT, Math.trunc(requestedLimit)),
  );
  const publishEvents = options?.publishEvents ?? publishConfirmedSyncEvents;

  const pending = await database.syncOutbox.findMany({
    where: {
      entityType: 'SOURCE',
      status: 'PENDING',
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: boundedLimit,
    select: { id: true, entityId: true },
  });

  if (pending.length === 0) {
    return {
      synced: true,
      selected: 0,
      distinctSources: 0,
      markedSent: 0,
      remainingPending: 0,
    };
  }

  const idsBySource = new Map<string, string[]>();
  for (const row of pending) {
    const ids = idsBySource.get(row.entityId);
    if (ids) ids.push(row.id);
    else idsBySource.set(row.entityId, [row.id]);
  }

  const events = [...idsBySource.keys()].map(sourceSyncEvent);
  let confirmedKeys: Set<string>;
  try {
    confirmedKeys = await publishEvents(events, env);
  } catch {
    confirmedKeys = new Set();
  }

  const confirmedOutboxIds: string[] = [];
  for (const [sourceId, outboxIds] of idsBySource.entries()) {
    if (confirmedKeys.has(`SOURCE:${sourceId}`)) {
      confirmedOutboxIds.push(...outboxIds);
    }
  }

  let markedSent = 0;
  if (confirmedOutboxIds.length > 0) {
    const updated = await database.syncOutbox.updateMany({
      where: {
        id: { in: confirmedOutboxIds },
        status: 'PENDING',
      },
      data: {
        status: 'SENT',
        sentAt: new Date(),
      },
    });
    markedSent = updated.count;
  }

  const remainingPending = await database.syncOutbox.count({
    where: {
      entityType: 'SOURCE',
      status: 'PENDING',
    },
  });

  return {
    synced: confirmedOutboxIds.length === pending.length,
    selected: pending.length,
    distinctSources: idsBySource.size,
    markedSent,
    remainingPending,
  };
}

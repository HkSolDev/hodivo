import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import {
  examPaperSyncEvent,
  mockTestSetSyncEvent,
  publishConfirmedSyncEvents,
  recruitmentUpdateSyncEvent,
  sourceSyncEvent,
  userJobTrackingSyncEvent,
  type SyncEvent,
} from './sync-queue.js';

export const DEFAULT_OUTBOX_BATCH_LIMIT = 100;
export const MAX_OUTBOX_BATCH_LIMIT = 500;

export type OutboxEntityType =
  | 'SOURCE'
  | 'EXAM_PAPER'
  | 'RECRUITMENT_UPDATE'
  | 'MOCK_TEST_SET'
  | 'MOCK_TEST_ATTEMPT'
  | 'USER_JOB_TRACKING'
  | 'ADVERTISER'
  | 'CORPORATE_COMPANY'
  | 'CORPORATE_ROLE'
  | 'PREP_PROGRESS'
  | 'GOVERNMENT_PREP'
  | 'MOCK_EXPLANATION'
  | 'MOCK_CHAT';
const ALL_OUTBOX_ENTITY_TYPES: readonly OutboxEntityType[] = [
  'SOURCE',
  'EXAM_PAPER',
  'RECRUITMENT_UPDATE',
  'MOCK_TEST_SET',
  'MOCK_TEST_ATTEMPT',
  'USER_JOB_TRACKING',
  'ADVERTISER',
  'CORPORATE_COMPANY',
  'CORPORATE_ROLE',
  'PREP_PROGRESS',
  'GOVERNMENT_PREP',
  'MOCK_EXPLANATION',
  'MOCK_CHAT',
];

export type OutboxTxClient = Pick<Prisma.TransactionClient, 'syncOutbox'>;

export interface OutboxPublishResult {
  synced: boolean;
  selected: number;
  distinctEntities: number;
  distinctSources: number;
  distinctExamPapers: number;
  distinctRecruitmentUpdates: number;
  markedSent: number;
  remainingPending: number;
}

/**
 * Records a pending sync event inside the caller's Neon transaction.
 * Keeping this in the same transaction guarantees the outbox record commits
 * or rolls back atomically with the mutation, independent of Redis.
 */
export async function recordSyncOutbox(
  db: OutboxTxClient,
  entityType: OutboxEntityType,
  entityId: string,
) {
  return db.syncOutbox.create({
    data: {
      entityType,
      entityId,
      status: 'PENDING',
    },
  });
}

export async function recordSourceSyncOutbox(
  db: OutboxTxClient,
  sourceId: string,
) {
  return recordSyncOutbox(db, 'SOURCE', sourceId);
}

export async function recordExamPaperSyncOutbox(
  db: OutboxTxClient,
  paperId: string,
) {
  return recordSyncOutbox(db, 'EXAM_PAPER', paperId);
}

export async function recordRecruitmentUpdateSyncOutbox(
  db: OutboxTxClient,
  updateId: string,
) {
  return recordSyncOutbox(db, 'RECRUITMENT_UPDATE', updateId);
}

export async function recordMockTestSetSyncOutbox(
  db: OutboxTxClient,
  setId: string,
) {
  return recordSyncOutbox(db, 'MOCK_TEST_SET', setId);
}

export async function recordUserJobTrackingSyncOutbox(
  db: OutboxTxClient,
  authUserId: string,
) {
  return recordSyncOutbox(db, 'USER_JOB_TRACKING', authUserId);
}

function toOutboxSyncEvent(
  entityType: OutboxEntityType,
  entityId: string,
): SyncEvent {
  if (entityType === 'EXAM_PAPER') return examPaperSyncEvent(entityId);
  if (entityType === 'RECRUITMENT_UPDATE') {
    return recruitmentUpdateSyncEvent(entityId);
  }
  if (
    entityType === 'MOCK_TEST_ATTEMPT' ||
    entityType === 'ADVERTISER' ||
    entityType === 'CORPORATE_COMPANY' ||
    entityType === 'CORPORATE_ROLE' ||
    entityType === 'PREP_PROGRESS' ||
    entityType === 'GOVERNMENT_PREP' ||
    entityType === 'MOCK_EXPLANATION' ||
    entityType === 'MOCK_CHAT'
  )
    return { entityType, entityId };
  if (entityType === 'MOCK_TEST_SET') {
    return mockTestSetSyncEvent(entityId);
  }
  if (entityType === 'USER_JOB_TRACKING') {
    return userJobTrackingSyncEvent(entityId);
  }
  return sourceSyncEvent(entityId);
}

function toOutboxEntityType(value: string): OutboxEntityType {
  if (
    value === 'EXAM_PAPER' ||
    value === 'RECRUITMENT_UPDATE' ||
    value === 'MOCK_TEST_SET' ||
    value === 'MOCK_TEST_ATTEMPT' ||
    value === 'USER_JOB_TRACKING' ||
    value === 'ADVERTISER' ||
    value === 'CORPORATE_COMPANY' ||
    value === 'CORPORATE_ROLE' ||
    value === 'PREP_PROGRESS' ||
    value === 'GOVERNMENT_PREP' ||
    value === 'MOCK_EXPLANATION' ||
    value === 'MOCK_CHAT'
  ) {
    return value;
  }
  return 'SOURCE';
}

/**
 * Publishes a bounded batch of pending outbox entries to hodivo:sync:v1,
 * grouping selected rows by (entityType, entityId) and marking only those
 * selected rows as SENT after Redis confirms their XADD.
 */
export async function publishPendingOutbox(options?: {
  database?: Pick<PrismaClient, 'syncOutbox'>;
  env?: NodeJS.ProcessEnv;
  limit?: number;
  entityTypes?: readonly OutboxEntityType[];
  entityId?: string;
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
  const targetTypes =
    options?.entityTypes && options.entityTypes.length > 0
      ? [...new Set(options.entityTypes)]
      : [...ALL_OUTBOX_ENTITY_TYPES];
  const publishEvents = options?.publishEvents ?? publishConfirmedSyncEvents;

  const where = {
    entityType: { in: targetTypes },
    entityId: options?.entityId,
    status: 'PENDING',
  } as const;
  const pending = await database.syncOutbox.findMany({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: boundedLimit,
    select: { id: true, entityType: true, entityId: true },
  });

  if (pending.length === 0) {
    return {
      synced: true,
      selected: 0,
      distinctEntities: 0,
      distinctSources: 0,
      distinctExamPapers: 0,
      distinctRecruitmentUpdates: 0,
      markedSent: 0,
      remainingPending: 0,
    };
  }

  const groups = new Map<
    string,
    { entityType: OutboxEntityType; entityId: string; outboxIds: string[] }
  >();
  for (const row of pending) {
    const entityType = toOutboxEntityType(row.entityType);
    const key = `${entityType}:${row.entityId}`;
    const existing = groups.get(key);
    if (existing) {
      existing.outboxIds.push(row.id);
    } else {
      groups.set(key, {
        entityType,
        entityId: row.entityId,
        outboxIds: [row.id],
      });
    }
  }

  let distinctSources = 0;
  let distinctExamPapers = 0;
  let distinctRecruitmentUpdates = 0;
  const events: SyncEvent[] = [];
  for (const group of groups.values()) {
    if (group.entityType === 'EXAM_PAPER') distinctExamPapers += 1;
    else if (group.entityType === 'RECRUITMENT_UPDATE') {
      distinctRecruitmentUpdates += 1;
    } else if (group.entityType === 'SOURCE') distinctSources += 1;
    events.push(toOutboxSyncEvent(group.entityType, group.entityId));
  }

  let confirmedKeys: Set<string>;
  try {
    confirmedKeys = await publishEvents(events, env);
  } catch {
    confirmedKeys = new Set();
  }

  const confirmedOutboxIds: string[] = [];
  for (const [key, group] of groups.entries()) {
    if (confirmedKeys.has(key)) {
      confirmedOutboxIds.push(...group.outboxIds);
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

  const remainingPending = await database.syncOutbox.count({ where });

  return {
    synced: confirmedOutboxIds.length === pending.length,
    selected: pending.length,
    distinctEntities: groups.size,
    distinctSources,
    distinctExamPapers,
    distinctRecruitmentUpdates,
    markedSent,
    remainingPending,
  };
}

export async function publishPendingSourceOutbox(options?: {
  database?: Pick<PrismaClient, 'syncOutbox'>;
  env?: NodeJS.ProcessEnv;
  limit?: number;
  publishEvents?: (
    events: readonly SyncEvent[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
}): Promise<OutboxPublishResult> {
  return publishPendingOutbox({
    ...options,
    entityTypes: ['SOURCE'],
  });
}

import {
  AnswerKeyStatus,
  NotificationOutboxEventType,
  RecruitmentUpdateKind,
  type Prisma,
  type PrismaClient,
} from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import { publishConfirmedNotificationEvents } from './notification-queue.js';

export const DEFAULT_NOTIFICATION_BATCH_LIMIT = 100;
export const MAX_NOTIFICATION_BATCH_LIMIT = 500;
export const DEFAULT_STALE_DISPATCH_MS = 60_000;
export const NOTIFICATION_RETENTION_DAYS = 30;

export function getNotificationExpiryCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * 86_400_000);
}

export type NotificationOutboxTxClient = Pick<
  Prisma.TransactionClient,
  'notificationOutboxEvent'
>;

export interface NotificationDispatchResult {
  dispatched: boolean;
  selected: number;
  markedDispatched: number;
  remainingPending: number;
}

type NotificationOutboxTarget =
  | { postId: string; paperId?: undefined; noticeId?: undefined }
  | { paperId: string; postId?: undefined; noticeId?: undefined }
  | { noticeId: string; postId?: undefined; paperId?: undefined };

const EXAM_UPDATE_EVENT_TYPES: Record<
  RecruitmentUpdateKind,
  NotificationOutboxEventType
> = {
  ADMIT_CARD: NotificationOutboxEventType.ADMIT_CARD_PUBLISHED,
  RESULT: NotificationOutboxEventType.RESULT_PUBLISHED,
  CITY_DETAILS: NotificationOutboxEventType.CITY_DETAILS_PUBLISHED,
};

async function recordNotificationOutboxEvent(
  db: NotificationOutboxTxClient,
  eventType: NotificationOutboxEventType,
  dedupeKey: string,
  target: NotificationOutboxTarget,
): Promise<void> {
  await db.notificationOutboxEvent.createMany({
    data: [
      {
        ...target,
        eventType,
        dedupeKey,
        status: 'PENDING',
      },
    ],
    skipDuplicates: true,
  });
}

export async function recordJobNotificationOutbox(
  db: NotificationOutboxTxClient,
  postId: string,
): Promise<void> {
  await recordNotificationOutboxEvent(
    db,
    NotificationOutboxEventType.JOB_PUBLISHED,
    `JOB_PUBLISHED:${postId}`,
    { postId },
  );
}

export async function recordPaperNotificationOutbox(
  db: NotificationOutboxTxClient,
  paperId: string,
): Promise<void> {
  await recordNotificationOutboxEvent(
    db,
    NotificationOutboxEventType.PAPER_PUBLISHED,
    `PAPER_PUBLISHED:${paperId}`,
    { paperId },
  );
}

export async function recordAnswerKeyNotificationOutbox(
  db: NotificationOutboxTxClient,
  paperId: string,
  answerKeyStatus: Exclude<AnswerKeyStatus, 'NONE'>,
): Promise<void> {
  await recordNotificationOutboxEvent(
    db,
    NotificationOutboxEventType.ANSWER_KEY_PUBLISHED,
    `ANSWER_KEY_PUBLISHED:${paperId}:${answerKeyStatus}`,
    { paperId },
  );
}

export async function recordExamUpdateNotificationOutbox(
  db: NotificationOutboxTxClient,
  noticeId: string,
  kind: RecruitmentUpdateKind,
): Promise<void> {
  const eventType = EXAM_UPDATE_EVENT_TYPES[kind];
  await recordNotificationOutboxEvent(
    db,
    eventType,
    `${eventType}:${noticeId}`,
    { noticeId },
  );
}

async function dispatchRows(
  rows: Array<{ id: string }>,
  database: Pick<PrismaClient, 'notificationOutboxEvent'>,
  env: NodeJS.ProcessEnv,
  publishEvents: (
    eventIds: readonly string[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>,
): Promise<NotificationDispatchResult> {
  if (rows.length === 0) {
    const remainingPending = await database.notificationOutboxEvent.count({
      where: { status: 'PENDING', fanoutCompletedAt: null },
    });
    return {
      dispatched: true,
      selected: 0,
      markedDispatched: 0,
      remainingPending,
    };
  }

  const ids = rows.map((row) => row.id);
  const confirmed = await publishEvents(ids, env);
  const confirmedIds = ids.filter((id) => confirmed.has(id));

  let markedDispatched = 0;
  if (confirmedIds.length > 0) {
    const updated = await database.notificationOutboxEvent.updateMany({
      where: {
        id: { in: confirmedIds },
        fanoutCompletedAt: null,
        status: { in: ['PENDING', 'DISPATCHED'] },
      },
      data: {
        status: 'DISPATCHED',
        dispatchedAt: new Date(),
      },
    });
    markedDispatched = updated.count;
  }

  const remainingPending = await database.notificationOutboxEvent.count({
    where: { status: 'PENDING', fanoutCompletedAt: null },
  });

  return {
    dispatched: confirmedIds.length === ids.length,
    selected: ids.length,
    markedDispatched,
    remainingPending,
  };
}

/**
 * Publishes pending notification outbox event IDs to hodivo:notifications:v1
 * and marks only Redis-confirmed rows as DISPATCHED.
 */
export async function publishPendingNotificationOutbox(options?: {
  database?: Pick<PrismaClient, 'notificationOutboxEvent'>;
  env?: NodeJS.ProcessEnv;
  limit?: number;
  publishEvents?: (
    eventIds: readonly string[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
}): Promise<NotificationDispatchResult> {
  const database = options?.database ?? prisma;
  const env = options?.env ?? process.env;
  const requestedLimit = options?.limit ?? DEFAULT_NOTIFICATION_BATCH_LIMIT;
  const boundedLimit = Math.max(
    1,
    Math.min(MAX_NOTIFICATION_BATCH_LIMIT, Math.trunc(requestedLimit)),
  );
  const publishEvents =
    options?.publishEvents ?? publishConfirmedNotificationEvents;

  const pending = await database.notificationOutboxEvent.findMany({
    where: {
      status: 'PENDING',
      fanoutCompletedAt: null,
      createdAt: { gt: getNotificationExpiryCutoff() },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: boundedLimit,
    select: { id: true },
  });

  return dispatchRows(pending, database, env, publishEvents);
}

/**
 * Recovers both PENDING events and DISPATCHED events that have not completed
 * fanout within `staleAfterMs` (for example after a Redis outage or worker crash).
 */
export async function recoverStrandedNotificationOutbox(options?: {
  database?: Pick<PrismaClient, 'notificationOutboxEvent'>;
  env?: NodeJS.ProcessEnv;
  limit?: number;
  staleAfterMs?: number;
  publishEvents?: (
    eventIds: readonly string[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
}): Promise<NotificationDispatchResult> {
  const database = options?.database ?? prisma;
  const env = options?.env ?? process.env;
  const requestedLimit = options?.limit ?? DEFAULT_NOTIFICATION_BATCH_LIMIT;
  const boundedLimit = Math.max(
    1,
    Math.min(MAX_NOTIFICATION_BATCH_LIMIT, Math.trunc(requestedLimit)),
  );
  const staleAfterMs = Math.max(
    0,
    options?.staleAfterMs ?? DEFAULT_STALE_DISPATCH_MS,
  );
  const cutoff = new Date(Date.now() - staleAfterMs);
  const publishEvents =
    options?.publishEvents ?? publishConfirmedNotificationEvents;

  const stranded = await database.notificationOutboxEvent.findMany({
    where: {
      fanoutCompletedAt: null,
      createdAt: { gt: getNotificationExpiryCutoff() },
      OR: [
        { status: 'PENDING' },
        {
          status: 'DISPATCHED',
          OR: [{ dispatchedAt: null }, { dispatchedAt: { lte: cutoff } }],
        },
      ],
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: boundedLimit,
    select: { id: true },
  });

  return dispatchRows(stranded, database, env, publishEvents);
}

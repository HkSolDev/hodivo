import type { PrismaClient } from '../../generated/prisma/index.js';
import { getNotificationExpiryCutoff } from './notification-outbox.js';

export const DEFAULT_CLEANUP_BATCH_SIZE = 100;

export interface NotificationCleanupResult {
  cutoff: string;
  batches: number;
  deletedDeliveries: number;
  deletedEvents: number;
}

export interface NeonHandoffCleanupResult {
  cutoff: string;
  batches: number;
  deletedHandoffEvents: number;
}

/**
 * Deletes expired local NotificationOutboxEvent rows (older than 30 days from createdAt,
 * regardless of event or delivery status) and their NotificationDelivery rows in bounded batches.
 * Safe to rerun; never touches Post, ExamPaper, or RecruitmentUpdate records.
 */
export async function cleanupExpiredNotificationOutbox(options: {
  database: PrismaClient;
  now?: Date;
  batchSize?: number;
  maxBatches?: number;
}): Promise<NotificationCleanupResult> {
  const { database } = options;
  const now = options.now ?? new Date();
  const cutoff = getNotificationExpiryCutoff(now);
  const batchSize = Math.max(
    1,
    Math.min(500, Math.trunc(options.batchSize ?? DEFAULT_CLEANUP_BATCH_SIZE)),
  );
  const maxBatches = Math.max(1, Math.trunc(options.maxBatches ?? 100));

  let batches = 0;
  let deletedDeliveries = 0;
  let deletedEvents = 0;

  while (batches < maxBatches) {
    const expired = await database.notificationOutboxEvent.findMany({
      where: { createdAt: { lte: cutoff } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: batchSize,
      select: { id: true },
    });

    if (expired.length === 0) break;

    const eventIds = expired.map((row) => row.id);
    const result = await database.$transaction(async (tx) => {
      const deliveries = await tx.notificationDelivery.deleteMany({
        where: { eventId: { in: eventIds } },
      });
      const events = await tx.notificationOutboxEvent.deleteMany({
        where: { id: { in: eventIds } },
      });
      return {
        deliveries: deliveries.count,
        events: events.count,
      };
    });

    batches += 1;
    deletedDeliveries += result.deliveries;
    deletedEvents += result.events;

    if (expired.length < batchSize) break;
  }

  return {
    cutoff: cutoff.toISOString(),
    batches,
    deletedDeliveries,
    deletedEvents,
  };
}

/**
 * Retires transferred (`transferredToSlaveAt != null`) and expired (>30 days)
 * NotificationOutboxEvent handoff rows on Neon in bounded batches to reclaim primary DB storage.
 */
export async function cleanupNeonNotificationHandoff(options: {
  database: PrismaClient;
  now?: Date;
  batchSize?: number;
  maxBatches?: number;
}): Promise<NeonHandoffCleanupResult> {
  const { database } = options;
  const now = options.now ?? new Date();
  const cutoff = getNotificationExpiryCutoff(now);
  const batchSize = Math.max(
    1,
    Math.min(500, Math.trunc(options.batchSize ?? DEFAULT_CLEANUP_BATCH_SIZE)),
  );
  const maxBatches = Math.max(1, Math.trunc(options.maxBatches ?? 100));

  let batches = 0;
  let deletedHandoffEvents = 0;

  while (batches < maxBatches) {
    const retired = await database.notificationOutboxEvent.findMany({
      where: {
        OR: [
          { transferredToSlaveAt: { not: null } },
          { createdAt: { lte: cutoff } },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: batchSize,
      select: { id: true },
    });

    if (retired.length === 0) break;

    const eventIds = retired.map((row) => row.id);
    const deleted = await database.notificationOutboxEvent.deleteMany({
      where: { id: { in: eventIds } },
    });

    batches += 1;
    deletedHandoffEvents += deleted.count;

    if (retired.length < batchSize) break;
  }

  return {
    cutoff: cutoff.toISOString(),
    batches,
    deletedHandoffEvents,
  };
}

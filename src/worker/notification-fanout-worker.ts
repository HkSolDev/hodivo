import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import 'dotenv/config';
import { createClient } from 'redis';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { requireNotificationLocalPrisma } from '../lib/notification-db.js';
import {
  assertNotificationPilotConfig,
  resolveEligibleRecipients,
} from '../lib/notification-matching.js';
import {
  getNotificationExpiryCutoff,
  recoverStrandedNotificationOutbox,
} from '../lib/notification-outbox.js';
import {
  NOTIFICATION_STREAM_KEY,
  type NotificationStreamEvent,
} from '../lib/notification-queue.js';

export const NOTIFICATION_GROUP_NAME = 'hodivo-notification-fanout';
export const DEFAULT_FANOUT_BATCH_SIZE = 100;
export const DEFAULT_RECLAIM_IDLE_MS = 30_000;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

export function computeBackoffWithJitter(
  attempt: number,
  baseMs: number = BASE_BACKOFF_MS,
  maxMs: number = MAX_BACKOFF_MS,
  randomFn: () => number = Math.random,
): number {
  const capped = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  const jitterMultiplier = 0.5 + randomFn() * 0.5;
  return Math.max(100, Math.round(capped * jitterMultiplier));
}

interface StreamMessageEntry {
  id: string;
  message: Record<string, string>;
}

function extractStreamMessages(response: unknown): StreamMessageEntry[] {
  if (!Array.isArray(response) || response.length === 0) return [];
  const first = response[0] as { messages?: unknown } | null | undefined;
  if (!first || !Array.isArray(first.messages)) return [];
  const entries: StreamMessageEntry[] = [];
  for (const item of first.messages) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as { id?: unknown; message?: unknown };
    if (
      typeof raw.id === 'string' &&
      raw.message &&
      typeof raw.message === 'object' &&
      !Array.isArray(raw.message)
    ) {
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw.message)) {
        if (typeof v === 'string') fields[k] = v;
      }
      entries.push({ id: raw.id, message: fields });
    }
  }
  return entries;
}

function extractAutoClaimMessages(response: unknown): StreamMessageEntry[] {
  if (
    !response ||
    typeof response !== 'object' ||
    !('messages' in response) ||
    !Array.isArray((response as { messages?: unknown }).messages)
  ) {
    return [];
  }
  const entries: StreamMessageEntry[] = [];
  for (const item of (response as { messages: unknown[] }).messages) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as { id?: unknown; message?: unknown };
    if (
      typeof raw.id === 'string' &&
      raw.message &&
      typeof raw.message === 'object' &&
      !Array.isArray(raw.message)
    ) {
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw.message)) {
        if (typeof v === 'string') fields[k] = v;
      }
      entries.push({ id: raw.id, message: fields });
    }
  }
  return entries;
}

export function parseNotificationStreamEvent(
  fields: Record<string, string>,
): NotificationStreamEvent | null {
  const eventId = fields.eventId?.trim();
  if (!eventId) return null;
  return { eventId };
}

export type FanoutEventResult =
  | {
      status: 'completed';
      ack: true;
      matchedUsers: number;
      deliveriesCreated: number;
    }
  | { status: 'already_completed'; ack: true; deliveriesCreated: 0 }
  | { status: 'expired'; ack: true }
  | { status: 'held'; reason: string; ack: true }
  | { status: 'ineligible'; ack: true }
  | { status: 'pilot_disabled'; ack: false }
  | { status: 'sync_pending'; reason: string; ack: false }
  | { status: 'missing_event'; ack: true };

/**
 * Fans out a local NotificationOutboxEvent into NotificationDelivery rows
 * strictly on the local Postgres database (`slave`). Never queries Neon.
 */
export async function fanoutNotificationEvent(
  eventId: string,
  options: {
    slave: PrismaClient;
    env?: NodeJS.ProcessEnv;
    batchSize?: number;
    now?: Date;
    onBatchCommitted?: (batchIndex: number) => void | Promise<void>;
  },
): Promise<FanoutEventResult> {
  const { slave } = options;
  const env = options.env ?? process.env;
  assertNotificationPilotConfig(env);
  const batchSize = Math.max(
    1,
    Math.min(500, Math.trunc(options.batchSize ?? DEFAULT_FANOUT_BATCH_SIZE)),
  );

  const event = await slave.notificationOutboxEvent.findUnique({
    where: { id: eventId },
  });
  if (!event) return { status: 'missing_event', ack: true };
  if (event.fanoutCompletedAt !== null || event.status === 'COMPLETED') {
    return { status: 'already_completed', ack: true, deliveriesCreated: 0 };
  }
  if (event.createdAt <= getNotificationExpiryCutoff(options.now)) {
    return { status: 'expired', ack: true };
  }

  const resolution = await resolveEligibleRecipients(event, {
    slave,
    env,
  });

  if (resolution.status === 'pilot_disabled') {
    return { status: 'pilot_disabled', ack: false };
  }
  if (resolution.status === 'sync_pending') {
    return { status: 'sync_pending', reason: resolution.reason, ack: false };
  }
  if (resolution.status === 'hold_for_review') {
    await slave.notificationOutboxEvent.updateMany({
      where: { id: event.id, fanoutCompletedAt: null },
      data: { status: 'FAILED' },
    });
    return { status: 'held', reason: resolution.reason, ack: true };
  }
  if (resolution.status === 'ineligible') {
    return { status: 'ineligible', ack: true };
  }

  let deliveriesCreated = 0;
  for (
    let i = 0, batchIndex = 0;
    i < resolution.userIds.length;
    i += batchSize, batchIndex += 1
  ) {
    const batch = resolution.userIds.slice(i, i + batchSize);
    const created = await slave.notificationDelivery.createMany({
      data: batch.map((userId) => ({
        eventId: event.id,
        userId,
        channel: 'EMAIL',
        status: 'QUEUED',
      })),
      skipDuplicates: true,
    });
    deliveriesCreated += created.count;
    if (options.onBatchCommitted) {
      await options.onBatchCommitted(batchIndex);
    }
  }

  await slave.notificationOutboxEvent.updateMany({
    where: { id: event.id, fanoutCompletedAt: null },
    data: {
      status: 'COMPLETED',
      fanoutCompletedAt: new Date(),
    },
  });

  return {
    status: 'completed',
    ack: true,
    matchedUsers: resolution.userIds.length,
    deliveriesCreated,
  };
}

export async function consumeNotificationStreamOnce(options: {
  slave: PrismaClient;
  env?: NodeJS.ProcessEnv;
  consumerName?: string;
  batchSize?: number;
  count?: number;
  readPending?: boolean;
  reclaimIdleMs?: number;
  now?: Date;
  onBatchCommitted?: (batchIndex: number) => void | Promise<void>;
  onAfterCommitBeforeAck?: (eventId: string) => void | Promise<void>;
}): Promise<{ processed: number; acked: number; retryPending: number }> {
  const env = options.env ?? process.env;
  const { slave } = options;
  assertNotificationPilotConfig(env);
  const url =
    env.NOTIFICATION_REDIS_URL?.trim() ||
    env.SYNC_REDIS_URL?.trim() ||
    env.JOBS_REDIS_URL?.trim();
  if (!url) return { processed: 0, acked: 0, retryPending: 0 };

  const redis = createClient({ url });
  redis.on('error', () => {});
  await redis.connect();
  try {
    try {
      await redis.xGroupCreate(
        NOTIFICATION_STREAM_KEY,
        NOTIFICATION_GROUP_NAME,
        '0',
        { MKSTREAM: true },
      );
    } catch (error) {
      if (!(error instanceof Error && error.message.includes('BUSYGROUP'))) {
        throw error;
      }
    }

    const consumer = options.consumerName ?? `fanout-${process.pid}`;
    let entries: StreamMessageEntry[] = [];
    if (options.reclaimIdleMs !== undefined) {
      const reclaimed = await redis.xAutoClaim(
        NOTIFICATION_STREAM_KEY,
        NOTIFICATION_GROUP_NAME,
        consumer,
        options.reclaimIdleMs,
        '0-0',
        { COUNT: options.count ?? 25 },
      );
      entries = extractAutoClaimMessages(reclaimed);
    }
    if (entries.length === 0) {
      const streamId = options.readPending ? '0' : '>';
      const response = await redis.xReadGroup(
        NOTIFICATION_GROUP_NAME,
        consumer,
        { key: NOTIFICATION_STREAM_KEY, id: streamId },
        { COUNT: options.count ?? 25 },
      );
      entries = extractStreamMessages(response);
    }

    let processed = 0;
    let acked = 0;
    let retryPending = 0;

    for (const entry of entries) {
      const parsed = parseNotificationStreamEvent(entry.message);
      if (!parsed) {
        await redis.xAck(
          NOTIFICATION_STREAM_KEY,
          NOTIFICATION_GROUP_NAME,
          entry.id,
        );
        acked += 1;
        continue;
      }

      processed += 1;
      const result = await fanoutNotificationEvent(parsed.eventId, {
        slave,
        env,
        batchSize: options.batchSize,
        now: options.now,
        onBatchCommitted: options.onBatchCommitted,
      });

      if (result.ack) {
        if (result.status === 'completed' && options.onAfterCommitBeforeAck) {
          await options.onAfterCommitBeforeAck(parsed.eventId);
        }
        await redis.xAck(
          NOTIFICATION_STREAM_KEY,
          NOTIFICATION_GROUP_NAME,
          entry.id,
        );
        acked += 1;
      } else {
        retryPending += 1;
      }
    }

    return { processed, acked, retryPending };
  } finally {
    if (redis.isOpen) {
      await redis.quit().catch(() => redis.disconnect());
    } else {
      void redis.disconnect();
    }
  }
}

async function runNotificationFanoutWorker() {
  const env = process.env;
  const slave = requireNotificationLocalPrisma(env);
  assertNotificationPilotConfig(env);
  const redisUrl =
    env.NOTIFICATION_REDIS_URL?.trim() ||
    env.SYNC_REDIS_URL?.trim() ||
    env.JOBS_REDIS_URL?.trim();
  if (!redisUrl) {
    await slave.$disconnect();
    throw new Error(
      'NOTIFICATION_REDIS_URL, SYNC_REDIS_URL, or JOBS_REDIS_URL is required.',
    );
  }

  let attempt = 0;
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  try {
    while (!stopping) {
      try {
        await recoverStrandedNotificationOutbox({ database: slave, env });
        const reclaimed = await consumeNotificationStreamOnce({
          slave,
          env,
          readPending: true,
          reclaimIdleMs: DEFAULT_RECLAIM_IDLE_MS,
        });
        const fresh = await consumeNotificationStreamOnce({
          slave,
          env,
          readPending: false,
        });
        const retryPending = reclaimed.retryPending + fresh.retryPending;
        if (retryPending > 0) {
          const waitMs = computeBackoffWithJitter(attempt);
          attempt += 1;
          await delay(waitMs);
        } else {
          attempt = 0;
          if (reclaimed.processed + fresh.processed === 0) {
            await delay(1_000);
          }
        }
      } catch (error) {
        console.error('notification-fanout-worker error:', error);
        const waitMs = computeBackoffWithJitter(attempt);
        attempt += 1;
        await delay(waitMs);
      }
    }
  } finally {
    await slave.$disconnect();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runNotificationFanoutWorker().catch((error) => {
    console.error('notification-fanout-worker failed:', error);
    process.exit(1);
  });
}

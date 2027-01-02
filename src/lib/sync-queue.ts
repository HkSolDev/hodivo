import { clearTimeout, setTimeout } from 'node:timers';
import { createClient } from 'redis';

// Stream consumed by the sync worker, which copies Neon rows into slave-db.
export const SYNC_STREAM_KEY = 'hodivo:sync:v1';
// Approximate cap so a stopped worker cannot grow Redis without bound.
const STREAM_MAX_LENGTH = 10_000;
const ENQUEUE_DEADLINE_MS = 2_000;

// The worker re-reads the row from Neon, so an event only names what changed:
// - SOURCE: the source and all of its posts (covers replaced or deleted posts)
// - CORPORATE_COMPANY: the company and all of its jobs
// - CORPORATE_ROLE: the role, its learning stages, videos and reading
// - MOCK_EXPLANATION: one explanation and its votes
// - MOCK_CHAT: one chat message
// - EXAM_PAPER: the exam paper row (upsert or delete)
// - RECRUITMENT_UPDATE: the update, its recruitment parent, and its post links
// - TYPING_EXAM_VERSION: the version, its exam and its passages
// - TYPING_PASSAGE / TYPING_ATTEMPT: that single row
export type SyncEntityType =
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
  | 'TYPING_EXAM_VERSION'
  | 'TYPING_PASSAGE'
  | 'TYPING_ATTEMPT'
  | 'MOCK_EXPLANATION'
  | 'MOCK_CHAT';

export interface SyncEvent {
  entityType: SyncEntityType;
  entityId: string;
}

export const sourceSyncEvent = (id: string): SyncEvent => ({
  entityType: 'SOURCE',
  entityId: id,
});
export const examPaperSyncEvent = (id: string): SyncEvent => ({
  entityType: 'EXAM_PAPER',
  entityId: id,
});
export const recruitmentUpdateSyncEvent = (id: string): SyncEvent => ({
  entityType: 'RECRUITMENT_UPDATE',
  entityId: id,
});
export const mockTestSetSyncEvent = (id: string): SyncEvent => ({
  entityType: 'MOCK_TEST_SET',
  entityId: id,
});
export const userJobTrackingSyncEvent = (id: string): SyncEvent => ({
  entityType: 'USER_JOB_TRACKING',
  entityId: id,
});
export const examVersionSyncEvent = (id: string): SyncEvent => ({
  entityType: 'TYPING_EXAM_VERSION',
  entityId: id,
});
export const passageSyncEvent = (id: string): SyncEvent => ({
  entityType: 'TYPING_PASSAGE',
  entityId: id,
});
export const attemptSyncEvent = (id: string): SyncEvent => ({
  entityType: 'TYPING_ATTEMPT',
  entityId: id,
});

function uniqueEvents(events: readonly SyncEvent[]): SyncEvent[] {
  const byKey = new Map(
    events.map((event) => [`${event.entityType}:${event.entityId}`, event]),
  );
  return [...byKey.values()];
}

/**
 * Publishes deduplicated events to hodivo:sync:v1 and returns the event keys
 * (`entityType:entityId`) whose XADD replies were explicitly confirmed by Redis.
 * On any connection error, timeout, or partial/uncertain reply, returns an
 * empty set so callers leave unconfirmed outbox records pending.
 */
export async function publishConfirmedSyncEvents(
  events: readonly SyncEvent[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<Set<string>> {
  const url = env.SYNC_REDIS_URL?.trim() || env.JOBS_REDIS_URL?.trim();
  const queued = uniqueEvents(events);
  if (!url || queued.length === 0) return new Set();

  const redis = createClient({
    url,
    socket: { connectTimeout: 500, reconnectStrategy: false },
  });
  redis.on('error', () => {});
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const replies = await Promise.race([
      (async () => {
        await redis.connect();
        const batch = redis.multi();
        for (const event of queued) {
          batch.xAdd(
            SYNC_STREAM_KEY,
            '*',
            { ...event },
            {
              TRIM: {
                strategy: 'MAXLEN',
                strategyModifier: '~',
                threshold: STREAM_MAX_LENGTH,
              },
            },
          );
        }
        return batch.exec();
      })(),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(
          () => reject(new Error('Sync enqueue timed out.')),
          ENQUEUE_DEADLINE_MS,
        );
      }),
    ]);

    if (!Array.isArray(replies) || replies.length !== queued.length) {
      console.error('sync event enqueue uncertain: reply count mismatch');
      return new Set();
    }

    const confirmed = new Set<string>();
    for (let i = 0; i < queued.length; i += 1) {
      const reply: unknown = replies[i];
      if (typeof reply === 'string' && reply.length > 0) {
        confirmed.add(`${queued[i].entityType}:${queued[i].entityId}`);
      }
    }
    if (confirmed.size !== queued.length) {
      console.error('sync event enqueue uncertain: incomplete XADD replies');
      return new Set();
    }
    return confirmed;
  } catch {
    console.error('sync event enqueue failed');
    return new Set();
  } finally {
    clearTimeout(deadline);
    redis.destroy();
  }
}

// Delivery runs after the Neon commit and must never fail the write itself. A
// missed event is repaired later by outbox retry or the worker's catch-up run.
// A short-lived connection lets CLI scripts exit as soon as they are done.
export async function enqueueSyncEvents(
  events: readonly SyncEvent[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  const queued = uniqueEvents(events);
  if (queued.length === 0) return false;
  const confirmed = await publishConfirmedSyncEvents(queued, env);
  return confirmed.size === queued.length;
}

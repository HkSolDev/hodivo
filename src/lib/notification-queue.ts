import { clearTimeout, setTimeout } from 'node:timers';
import { createClient } from 'redis';

// Stream consumed by the notification fanout worker.
export const NOTIFICATION_STREAM_KEY = 'hodivo:notifications:v1';
const STREAM_MAX_LENGTH = 10_000;
const ENQUEUE_DEADLINE_MS = 2_000;

export interface NotificationStreamEvent {
  eventId: string;
}

function uniqueEventIds(eventIds: readonly string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of eventIds) {
    const id = raw.trim();
    if (id && !seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  return unique;
}

/**
 * Publishes deduplicated notification outbox event IDs to hodivo:notifications:v1
 * and returns the event IDs whose XADD replies were explicitly confirmed by Redis.
 * On connection errors or timeouts, returns an empty set so outbox rows remain recoverable.
 */
export async function publishConfirmedNotificationEvents(
  eventIds: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<Set<string>> {
  const url =
    env.NOTIFICATION_REDIS_URL?.trim() ||
    env.SYNC_REDIS_URL?.trim() ||
    env.JOBS_REDIS_URL?.trim();
  const queued = uniqueEventIds(eventIds);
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
        for (const eventId of queued) {
          batch.xAdd(
            NOTIFICATION_STREAM_KEY,
            '*',
            { eventId },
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
          () => reject(new Error('Notification enqueue timed out.')),
          ENQUEUE_DEADLINE_MS,
        );
      }),
    ]);

    if (!Array.isArray(replies) || replies.length !== queued.length) {
      return new Set();
    }

    const confirmed = new Set<string>();
    for (let i = 0; i < queued.length; i += 1) {
      const reply: unknown = replies[i];
      if (typeof reply === 'string' && reply.length > 0) {
        confirmed.add(queued[i]);
      }
    }
    return confirmed;
  } catch {
    return new Set();
  } finally {
    clearTimeout(deadline);
    if (redis.isOpen) {
      await redis.quit().catch(() => redis.disconnect());
    } else {
      void redis.disconnect();
    }
  }
}

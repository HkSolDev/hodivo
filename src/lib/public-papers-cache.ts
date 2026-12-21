import { clearTimeout, setTimeout } from 'node:timers';
import { createClient } from 'redis';
import { prismaRead } from '../db.js';
import {
  getPublicPaperDetail,
  getPublicPaperHub,
  listPublicPaperHubs,
} from './public-papers.js';

export type PublicPapersRedisClient = Pick<
  ReturnType<typeof createClient>,
  'isReady' | 'isOpen' | 'get' | 'set' | 'destroy'
>;

export function createPublicPapersCache(
  url: string,
  redisOverride?: PublicPapersRedisClient,
) {
  const redis =
    redisOverride ??
    (() => {
      const client = createClient({
        url,
        disableOfflineQueue: true,
        commandsQueueMaxLength: 256,
        socket: { connectTimeout: 500 },
      });
      client.on('error', () => {});
      void client.connect().catch(() => {});
      return client;
    })();

  async function withDeadline<T>(command: Promise<T>): Promise<T | undefined> {
    let cancelTimer = () => {};
    try {
      return await Promise.race([
        command,
        new Promise<undefined>((resolve) => {
          const timer = setTimeout(resolve, 150);
          cancelTimer = () => clearTimeout(timer);
        }),
      ]);
    } catch {
      return undefined;
    } finally {
      cancelTimer();
    }
  }

  async function readRevision(database: typeof prismaRead) {
    const [row] = await database.$queryRaw<{ revision: string }[]>`
      SELECT "revision" FROM "ExamPaperCacheRevision" WHERE "singleton"
    `;
    return row?.revision;
  }

  async function cachedRead<T>(
    keyPrefix: string,
    load: () => Promise<T>,
    database: typeof prismaRead,
  ): Promise<T> {
    if (!redis.isReady) return load();
    const revision = await readRevision(database).catch(() => undefined);
    if (!revision) return load();

    const key = `${keyPrefix}:${revision}`;
    const stored = await withDeadline(redis.get(key));
    if (stored) {
      try {
        return JSON.parse(stored) as T;
      } catch {
        // Treat an unreadable entry as a cache miss.
      }
    }

    const value = await load();
    if (
      stored !== undefined &&
      value !== null &&
      (await readRevision(database).catch(() => undefined)) === revision
    ) {
      await withDeadline(
        redis.set(key, JSON.stringify(value), {
          expiration: { type: 'EX', value: 86_400 },
        }),
      );
    }
    return value;
  }

  function readHubs(database: typeof prismaRead = prismaRead) {
    return cachedRead(
      'hodivo:papers:hubs:v1',
      () => listPublicPaperHubs(database),
      database,
    );
  }

  function readHub(examKey: string, database: typeof prismaRead = prismaRead) {
    return cachedRead(
      `hodivo:papers:hub:v2:${examKey}`,
      () => getPublicPaperHub(examKey, database),
      database,
    );
  }

  function readDetail(
    examKey: string,
    slug: string,
    database: typeof prismaRead = prismaRead,
  ) {
    return cachedRead(
      `hodivo:papers:detail:v4:${examKey}:${slug}`,
      () => getPublicPaperDetail(examKey, slug, database),
      database,
    );
  }

  return {
    readHubs,
    readHub,
    readDetail,
    close() {
      if (redis.isOpen) redis.destroy();
    },
  };
}

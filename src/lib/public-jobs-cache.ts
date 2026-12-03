import { clearTimeout, setTimeout } from 'node:timers';
import { createClient } from 'redis';
import { prismaRead } from '../db.js';
import { getPublicJob, listPublicJobs } from './public-jobs.js';
import { JOB_TRENDING_KEY, readJobVisitors } from './job-visitors.js';
import { readDailyJobVisitors } from './job-visitor-history.js';
import { totalJobVisitors } from './job-visitor-summary.js';
import { indiaDateKey } from '../../frontend/india-date.js';

export type PublicJobsRedisClient = Pick<
  ReturnType<typeof createClient>,
  'isReady' | 'isOpen' | 'get' | 'set' | 'hGetAll' | 'destroy'
>;

export function createPublicJobsCache(
  url: string,
  redisOverride?: PublicJobsRedisClient,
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

  // v3 includes linked ExamPaper summaries and ExamPaperCacheRevision.
  async function readDetail(id: string, database = prismaRead) {
    const load = () => getPublicJob(id, database);
    if (!redis.isReady) return load();

    // Committed Post, Source, and ExamPaperCacheRevision versions retire keys even during Redis outages.
    async function version() {
      const [row] = await database.$queryRaw<
        { id: string; post: string; source: string; papersRev: string | null }[]
      >`
        SELECT p.id AS id, p.xmin::text AS post, s.xmin::text AS source,
               (SELECT "revision" FROM "ExamPaperCacheRevision" WHERE "singleton") AS "papersRev"
        FROM "Post" p JOIN "Source" s ON s.id = p."sourceId"
        WHERE p.id = ${id} OR p.slug = ${id}
        ORDER BY (p.id = ${id}) DESC
        LIMIT 1
      `;
      return row
        ? `hodivo:jobs:detail:v3:${row.id}:${row.post}:${row.source}:${row.papersRev ?? '0'}`
        : null;
    }

    const key = await version();
    if (!key) return null;
    const stored = await withDeadline(redis.get(key));
    if (stored) {
      try {
        return JSON.parse(stored) as NonNullable<
          Awaited<ReturnType<typeof getPublicJob>>
        >;
      } catch {
        // Treat an unreadable entry as a cache miss.
      }
    }
    const job = await load();
    if (stored !== undefined && job && (await version()) === key) {
      await withDeadline(
        redis.set(key, JSON.stringify(job), {
          expiration: { type: 'EX', value: 86_400 },
        }),
      );
    }
    return job;
  }

  async function readListing(
    page: number,
    pageSize: number,
    filters: Parameters<typeof listPublicJobs>[2],
    database = prismaRead,
    now = new Date(),
  ) {
    const popular = filters?.sort === 'popular';
    const fields =
      popular && redis.isReady
        ? await withDeadline(redis.hGetAll(JOB_TRENDING_KEY))
        : undefined;
    const snapshot = fields && readJobVisitors(fields, now.getTime(), true);
    const load = () =>
      listPublicJobs(page, pageSize, filters, database, now, snapshot?.counts);
    if (
      !redis.isReady ||
      page !== 1 ||
      (pageSize !== 10 && pageSize !== 30) ||
      (filters?.sort !== 'newest' && !snapshot) ||
      filters?.q ||
      filters?.qualification ||
      filters?.state ||
      (filters?.status && filters.status !== 'open')
    )
      return load();

    async function version() {
      const [row] = await database.$queryRaw<{ revision: string }[]>`
        SELECT "revision" FROM "JobsListingRevision" WHERE "singleton"
      `;
      return row?.revision;
    }

    const revision = await version().catch(() => undefined);
    if (!revision) return load();
    const date = indiaDateKey(now);
    const key = snapshot
      ? `hodivo:jobs:popular:v3:${date}:${pageSize}:${revision}:${snapshot.revision}`
      : `hodivo:jobs:listing:v2:${date}:${pageSize}:${revision}`;
    const stored = await withDeadline(redis.get(key));
    if (stored) {
      try {
        return JSON.parse(stored) as Awaited<ReturnType<typeof listPublicJobs>>;
      } catch {
        // Treat an unreadable entry as a cache miss.
      }
    }

    const jobs = await load();
    const nextIndiaMidnight = Date.parse(`${date}T18:30:00Z`);
    // A late fill can target only its original revision and India date.
    if (
      stored !== undefined &&
      (await version().catch(() => undefined)) === revision &&
      Date.now() < nextIndiaMidnight
    ) {
      await withDeadline(
        redis.set(key, JSON.stringify(jobs), {
          expiration: {
            type: 'PXAT',
            value: snapshot
              ? Math.min(nextIndiaMidnight, Date.now() + 3_600_000)
              : nextIndiaMidnight,
          },
        }),
      );
    }
    return jobs;
  }

  async function readVisitorCounts(ids: string[]) {
    if (!redis.isReady) return {};
    const totals = await Promise.all(
      ids.map(async (id) => {
        const days = await withDeadline(readDailyJobVisitors(redis, id));
        return [id, days ? totalJobVisitors(days) : 0] as const;
      }),
    );
    return Object.fromEntries(totals.filter(([, count]) => count > 0));
  }

  return {
    readVisitorCounts,
    readDetail,
    readListing,
    close() {
      if (redis.isOpen) redis.destroy();
    },
  };
}

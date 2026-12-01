import { createClient } from 'redis';
import { prismaRead } from '../src/db.js';
import { activeApplicationWhere } from '../src/lib/application-deadline.js';
import { refreshJobTrending } from '../src/lib/job-trending-refresh.js';
import {
  backfillDailyJobVisitors,
  refreshDailyJobVisitors,
} from '../src/lib/job-visitor-daily-refresh.js';
import { refreshJobVisitors } from '../src/lib/job-visitors.js';

async function main() {
  const args = process.argv.slice(2);
  const backfill = args[0] === '--backfill' && args.length === 3;
  if (args.length && !backfill) {
    throw new Error('Invalid arguments: use --backfill FROM THROUGH');
  }
  const {
    JOBS_REDIS_URL,
    VERCEL_ANALYTICS_TOKEN,
    VERCEL_PROJECT_ID,
    VERCEL_TEAM_ID,
  } = process.env;
  if (
    !JOBS_REDIS_URL ||
    !VERCEL_ANALYTICS_TOKEN ||
    !VERCEL_PROJECT_ID ||
    !VERCEL_TEAM_ID
  ) {
    throw new Error('Missing Redis or Vercel Analytics configuration');
  }

  if (
    !process.env.SLAVE_DATABASE_URL?.trim() &&
    !process.env.DATABASE_URL?.trim()
  ) {
    throw new Error('Missing database configuration for visitor job lookup');
  }

  const redis = createClient({
    url: JOBS_REDIS_URL,
    socket: { connectTimeout: 2_000, reconnectStrategy: false },
    disableOfflineQueue: true,
  });
  redis.on('error', () => {});
  const deadline = backfill
    ? undefined
    : setTimeout(() => {
        if (redis.isOpen) redis.destroy();
      }, 30_000);
  try {
    await redis.connect();
    const config = {
      token: VERCEL_ANALYTICS_TOKEN,
      projectId: VERCEL_PROJECT_ID,
      teamId: VERCEL_TEAM_ID,
    };
    const findJobs = (paths: string[]) =>
      prismaRead.post.findMany({
        where: { OR: [{ id: { in: paths } }, { slug: { in: paths } }] },
        select: {
          id: true,
          slug: true,
          publishedAt: true,
          applicationLastDate: true,
        },
      });
    const knownPaths = async (until: Date) => {
      const jobs = await prismaRead.post.findMany({
        where: { publishedAt: { lt: until } },
        select: { id: true, slug: true },
      });
      return jobs.flatMap(({ id, slug }) => (slug ? [id, slug] : [id]));
    };

    const now = new Date();
    if (backfill) {
      await backfillDailyJobVisitors(
        redis,
        config,
        findJobs,
        args[1],
        args[2],
        now,
        fetch,
        knownPaths,
      );
      console.log(
        `Backfilled visitor counts from ${args[1]} through ${args[2]}`,
      );
    } else {
      const results = await Promise.allSettled([
        refreshJobVisitors(redis, config, fetch, findJobs, knownPaths),
        refreshDailyJobVisitors(
          redis,
          config,
          findJobs,
          now,
          fetch,
          knownPaths,
        ),
      ]);
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason;
      }
    }

    const scoreTime = new Date();
    const openJobs = await prismaRead.post.findMany({
      where: {
        AND: [
          activeApplicationWhere(scoreTime),
          { publishedAt: { lte: scoreTime } },
        ],
      },
      select: { id: true },
    });
    const changed = await refreshJobTrending(
      redis,
      openJobs.map(({ id }) => id),
      scoreTime,
    );
    console.log(
      changed === null
        ? 'Skipped outdated Trending refresh'
        : `Changed Trending scores: ${changed}`,
    );
  } finally {
    clearTimeout(deadline);
    if (redis.isOpen) redis.destroy();
    await prismaRead.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error &&
      /^(Missing Redis|Missing database|Vercel Analytics returned|Invalid )/.test(
        error.message,
      )
      ? error.message
      : 'Job analytics refresh failed',
  );
  process.exitCode = 1;
});

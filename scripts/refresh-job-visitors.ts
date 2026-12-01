import { createClient } from 'redis';
import { prismaRead } from '../src/db.js';
import { refreshDailyJobVisitors } from '../src/lib/job-visitor-daily-refresh.js';
import { refreshJobVisitors } from '../src/lib/job-visitors.js';

async function main() {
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
  const deadline = setTimeout(() => {
    if (redis.isOpen) redis.destroy();
  }, 15_000);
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
    const windows = ['last7Days', 'last24Hours'] as const;
    const results = await Promise.allSettled([
      ...windows.map((window) =>
        refreshJobVisitors(redis, config, fetch, findJobs, window),
      ),
      refreshDailyJobVisitors(redis, config, findJobs),
    ]);
    for (const [index, result] of results.entries()) {
      if (result.status === 'rejected') throw result.reason;
      if (result.value === undefined) continue;
      console.log(
        result.value === null
          ? `Skipped outdated visitor refresh (${windows[index]})`
          : `Changed visitor counts (${windows[index]}): ${result.value}`,
      );
    }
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

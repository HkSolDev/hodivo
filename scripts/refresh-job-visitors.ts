import { createClient } from 'redis';
import { prismaRead } from '../src/db.js';
import { activeApplicationWhere } from '../src/lib/application-deadline.js';
import { refreshCloudflareJobViews } from '../src/lib/job-cloudflare-refresh.js';
import { refreshJobTrending } from '../src/lib/job-trending-refresh.js';
import { backfillDailyJobVisitors } from '../src/lib/job-visitor-daily-refresh.js';

async function main() {
  const args = process.argv.slice(2);
  const backfill = args[0] === '--backfill' && args.length === 3;
  const dryRun = args[0] === '--dry-run' && args.length === 1;
  if (args.length && !backfill && !dryRun) {
    throw new Error(
      'Invalid arguments: use --dry-run or --backfill FROM THROUGH',
    );
  }
  const {
    JOBS_REDIS_URL,
    CLOUDFLARE_ANALYTICS_TOKEN,
    CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_ANALYTICS_HOSTNAME,
  } = process.env;
  if (
    !CLOUDFLARE_ANALYTICS_TOKEN ||
    !CLOUDFLARE_ACCOUNT_ID ||
    !CLOUDFLARE_ANALYTICS_HOSTNAME
  ) {
    throw new Error('Missing Cloudflare Analytics configuration');
  }
  if (!JOBS_REDIS_URL) throw new Error('Missing Redis configuration');
  const config = {
    token: CLOUDFLARE_ANALYTICS_TOKEN,
    accountId: CLOUDFLARE_ACCOUNT_ID,
    hostname: CLOUDFLARE_ANALYTICS_HOSTNAME,
  };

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
    const findOpenJobs = (now: Date) =>
      prismaRead.post.findMany({
        where: {
          AND: [activeApplicationWhere(now), { publishedAt: { lte: now } }],
        },
        select: { id: true, publishedAt: true },
      });

    const now = new Date();
    if (!backfill) {
      const result = await refreshCloudflareJobViews(
        redis,
        config,
        findJobs,
        await findOpenJobs(now),
        now,
        dryRun,
      );
      console.log(JSON.stringify(result, null, dryRun ? 2 : undefined));
      return;
    }
    await backfillDailyJobVisitors(
      redis,
      config,
      findJobs,
      args[1],
      args[2],
      now,
    );
    console.log(`Backfilled view counts from ${args[1]} through ${args[2]}`);

    const scoreTime = new Date();
    const changed = await refreshJobTrending(
      redis,
      await findOpenJobs(scoreTime),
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
      /^(Missing (Redis|database|Cloudflare)|Cloudflare Analytics returned|Invalid )/.test(
        error.message,
      )
      ? error.message
      : 'Job analytics refresh failed',
  );
  process.exitCode = 1;
});

import {
  fetchCloudflareJobViews,
  type CloudflareAnalyticsConfig,
} from './job-cloudflare-views.js';
import {
  scoreJobTrending,
  type TrendingJobInput,
} from './job-trending-refresh.js';
import {
  collectDailyJobCounts,
  saveDailyJobCounts,
} from './job-visitor-daily-refresh.js';
import { readDailyJobVisitors } from './job-visitor-history.js';
import {
  cloudflarePathIds,
  JOB_TRENDING_KEY,
  JOB_VIEWS_24H_KEY,
  resolveJobVisitorCounts,
  saveJobVisitorSnapshot,
} from './job-visitors.js';

export async function refreshCloudflareJobViews(
  redis: Parameters<typeof readDailyJobVisitors>[0] &
    Parameters<typeof saveJobVisitorSnapshot>[0],
  config: CloudflareAnalyticsConfig,
  findJobs: Parameters<typeof collectDailyJobCounts>[0]['findJobs'],
  openJobs: readonly TrendingJobInput[],
  now: Date,
  dryRun: boolean,
  request = fetch,
) {
  const [paths, daily] = await Promise.all([
    fetchCloudflareJobViews(
      config,
      new Date(now.getTime() - 86_400_000),
      now,
      request,
    ),
    collectDailyJobCounts({ config, findJobs, request }, now),
  ]);
  const counts = cloudflarePathIds(paths);
  const jobs = counts.size ? await findJobs([...counts.keys()]) : [];
  const recent = await resolveJobVisitorCounts(counts, () =>
    Promise.resolve(jobs),
  );

  const pendingDays = new Map<string, Record<string, number>>();
  for (const { id, date, count } of daily) {
    const days = pendingDays.get(id) ?? {};
    days[date] = count;
    pendingDays.set(id, days);
  }
  const scores = await scoreJobTrending(openJobs, now, recent, async (id) => ({
    ...(await readDailyJobVisitors(redis, id)),
    ...pendingDays.get(id),
  }));

  if (!dryRun) {
    await saveDailyJobCounts(redis, daily, now);
    await saveJobVisitorSnapshot(
      redis,
      JOB_VIEWS_24H_KEY,
      recent,
      now.getTime(),
    );
    return {
      changedTrendingScores: await saveJobVisitorSnapshot(
        redis,
        JOB_TRENDING_KEY,
        scores,
        now.getTime(),
      ),
    };
  }

  const matchedPaths = new Set(
    jobs.flatMap(({ id, slug }) => (slug ? [id, slug] : [id])),
  );
  return {
    returnedPaths: paths.size,
    matchedJobs: recent.size,
    unmatchedPaths: [...paths.keys()].filter((path) => {
      const id = path.slice('/jobs/'.length);
      return !counts.has(id) || !matchedPaths.has(id);
    }),
    rankings: openJobs
      .map((entry) => {
        const id = typeof entry === 'string' ? entry : entry.id;
        const publishedAt =
          typeof entry === 'string' ? null : entry.publishedAt;
        return {
          id,
          publishedAt,
          views24h: recent.get(id) ?? 0,
          score: scores.get(id) ?? 0,
        };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0) ||
          a.id.localeCompare(b.id, 'en'),
      )
      .map(({ id, views24h, score }, index) => ({
        rank: index + 1,
        id,
        views24h,
        score,
      })),
  };
}

import { indiaDateKey } from '../../frontend/india-date.js';
import { jobAgeDays } from './job-trending-score.js';
import { readDailyJobVisitors } from './job-visitor-history.js';
import { summarizeJobVisitors } from './job-visitor-summary.js';
import {
  JOB_TRENDING_KEY,
  JOB_VIEWS_24H_KEY,
  readJobVisitors,
  saveJobVisitorSnapshot,
} from './job-visitors.js';

export type TrendingJobInput =
  string | { id: string; publishedAt: Date | null };

export async function refreshJobTrending(
  redis: Parameters<typeof readDailyJobVisitors>[0] &
    Parameters<typeof saveJobVisitorSnapshot>[0],
  openJobs: readonly TrendingJobInput[],
  now = new Date(),
) {
  const recent = readJobVisitors(
    await redis.hGetAll(JOB_VIEWS_24H_KEY),
    now.getTime(),
  )?.counts;
  const scores = await scoreJobTrending(openJobs, now, recent, (id) =>
    readDailyJobVisitors(redis, id),
  );
  return saveJobVisitorSnapshot(redis, JOB_TRENDING_KEY, scores, now.getTime());
}

export async function scoreJobTrending(
  openJobs: readonly TrendingJobInput[],
  now: Date,
  recent: ReadonlyMap<string, number> | undefined,
  readDays: (id: string) => Promise<Record<string, number>>,
) {
  const today = indiaDateKey(now);
  const nowMs = now.getTime();
  const scores = new Map<string, number>();

  for (let offset = 0; offset < openJobs.length; offset += 100) {
    await Promise.all(
      openJobs.slice(offset, offset + 100).map(async (entry) => {
        const id = typeof entry === 'string' ? entry : entry.id;
        const publishedAt =
          typeof entry === 'string' ? null : entry.publishedAt;
        const rawAgeDays = jobAgeDays(publishedAt, nowMs);
        const ageDays =
          rawAgeDays === undefined ? undefined : Math.max(0, rawAgeDays);
        const days = await readDays(id);
        const { score } = summarizeJobVisitors(
          days,
          today,
          recent?.get(id) ?? 0,
          ageDays,
        );
        if (score > 0) scores.set(id, score);
      }),
    );
  }

  return scores;
}

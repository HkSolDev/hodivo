import { indiaDateKey } from '../../frontend/india-date.js';
import { jobAgeDays } from './job-trending-score.js';
import { readDailyJobVisitors } from './job-visitor-history.js';
import { summarizeJobVisitors } from './job-visitor-summary.js';
import {
  JOB_TRENDING_KEY,
  JOB_VISITORS_24H_KEY,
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
  const today = indiaDateKey(now);
  const nowMs = now.getTime();
  const recent = readJobVisitors(
    await redis.hGetAll(JOB_VISITORS_24H_KEY),
    nowMs,
  )?.counts;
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
        const days = await readDailyJobVisitors(redis, id);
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

  return saveJobVisitorSnapshot(redis, JOB_TRENDING_KEY, scores, nowMs);
}

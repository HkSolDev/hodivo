import { indiaDateKey } from '../../frontend/india-date.js';
import { readDailyJobVisitors } from './job-visitor-history.js';
import { summarizeJobVisitors } from './job-visitor-summary.js';
import {
  JOB_TRENDING_KEY,
  JOB_VISITORS_24H_KEY,
  readJobVisitors,
  saveJobVisitorSnapshot,
} from './job-visitors.js';

export async function refreshJobTrending(
  redis: Parameters<typeof readDailyJobVisitors>[0] &
    Parameters<typeof saveJobVisitorSnapshot>[0],
  openIds: readonly string[],
  now = new Date(),
) {
  const today = indiaDateKey(now);
  const recent = readJobVisitors(
    await redis.hGetAll(JOB_VISITORS_24H_KEY),
    now.getTime(),
  )?.counts;
  const scores = new Map<string, number>();

  for (let offset = 0; offset < openIds.length; offset += 100) {
    await Promise.all(
      openIds.slice(offset, offset + 100).map(async (id) => {
        const days = await readDailyJobVisitors(redis, id);
        const { score } = summarizeJobVisitors(
          days,
          today,
          recent?.get(id) ?? 0,
        );
        if (score > 0) scores.set(id, score);
      }),
    );
  }

  return saveJobVisitorSnapshot(redis, JOB_TRENDING_KEY, scores, now.getTime());
}

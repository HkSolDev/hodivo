import type { createClient } from 'redis';

type VisitorHistoryRedis = Pick<
  ReturnType<typeof createClient>,
  'eval' | 'hGetAll'
>;

export const DAILY_JOB_VISITOR_TTL_SECONDS = 30 * 24 * 60 * 60;

const saveNewerCount = `
local current = redis.call('HGET', KEYS[1], ARGV[1])
if current and tonumber(string.match(current, '^%d+')) >= tonumber(ARGV[2]) then
  return 0
end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2] .. ':' .. ARGV[3])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
return 1
`;

function historyKey(jobId: string) {
  return `hodivo:jobs:views:daily:v1:${jobId}`;
}

export function saveDailyJobVisitors(
  redis: VisitorHistoryRedis,
  jobId: string,
  date: string,
  visitors: number,
  pollStartedAt: number,
) {
  return redis.eval(saveNewerCount, {
    keys: [historyKey(jobId)],
    arguments: [
      date,
      String(pollStartedAt),
      String(visitors),
      String(DAILY_JOB_VISITOR_TTL_SECONDS),
    ],
  });
}

export async function readDailyJobVisitors(
  redis: Pick<VisitorHistoryRedis, 'hGetAll'>,
  jobId: string,
) {
  const days = await redis.hGetAll(historyKey(jobId));
  return Object.fromEntries(
    Object.entries(days).flatMap(([date, entry]) => {
      const count = Number(entry.split(':')[1]);
      return Number.isSafeInteger(count) && count >= 0 ? [[date, count]] : [];
    }),
  );
}

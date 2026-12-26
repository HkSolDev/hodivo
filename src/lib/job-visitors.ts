import type { createClient } from 'redis';

import {
  fetchCloudflareJobViews,
  type CloudflareAnalyticsConfig,
} from './job-cloudflare-views.js';

export const JOB_VIEWS_24H_KEY = 'hodivo:jobs:views:24h:v1';
export const JOB_TRENDING_KEY = 'hodivo:jobs:trending:v1';
const DAY_MS = 86_400_000;
const MAX_AGE_MS = 3_600_000;

const applySnapshot = `
local current = redis.call('HGET', KEYS[1], '_startedAt')
if current and tonumber(current) >= tonumber(ARGV[1]) then return nil end
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
if now - tonumber(ARGV[1]) >= tonumber(ARGV[4]) then return nil end
local incoming = cjson.decode(ARGV[2])
local changed = 0
for id, value in pairs(incoming) do
  if redis.call('HGET', KEYS[1], id) ~= value then
    redis.call('HSET', KEYS[1], id, value)
    changed = changed + 1
  end
end
for _, id in ipairs(redis.call('HKEYS', KEYS[1])) do
  if id ~= '_startedAt' and id ~= '_refreshedAt' and id ~= '_revision' and incoming[id] == nil then
    redis.call('HDEL', KEYS[1], id)
    changed = changed + 1
  end
end
if not current or changed > 0 then
  redis.call('HSET', KEYS[1], '_revision', ARGV[3])
end
redis.call('HSET', KEYS[1], '_startedAt', ARGV[1], '_refreshedAt', string.format('%.0f', now))
redis.call('PEXPIRE', KEYS[1], ARGV[4])
return changed
`;

type VisitorRedis = Pick<ReturnType<typeof createClient>, 'eval'>;

export async function fetchJobVisitorCounts(
  config: CloudflareAnalyticsConfig,
  since: Date,
  until: Date,
  request = fetch,
) {
  return cloudflarePathIds(
    await fetchCloudflareJobViews(config, since, until, request),
  );
}

export function cloudflarePathIds(counts: ReadonlyMap<string, number>) {
  const byPath = new Map<string, number>();
  for (const [path, count] of counts) {
    const id = path.slice('/jobs/'.length);
    if (
      path.startsWith('/jobs/') &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(id) &&
      !['_startedAt', '_refreshedAt', '_revision'].includes(id)
    )
      byPath.set(id, count);
  }
  return byPath;
}

type FindVisitorJobs = (
  paths: string[],
) => Promise<ReadonlyArray<{ id: string; slug: string | null }>>;

export async function resolveJobVisitorCounts(
  counts: ReadonlyMap<string, number>,
  findJobs: FindVisitorJobs,
) {
  if (!counts.size) return new Map<string, number>();

  const jobs = await findJobs([...counts.keys()]);
  const jobIds = new Set(jobs.map(({ id }) => id));
  const resolved = new Map<string, number>();
  for (const { id, slug } of jobs) {
    // The detail route resolves IDs before slugs. Prefer one path per job to
    // keep the canonical job path as the ranking input.
    const canonical = slug && !jobIds.has(slug) ? counts.get(slug) : undefined;
    const visitors = canonical ?? counts.get(id);
    if (visitors !== undefined) resolved.set(id, visitors);
  }
  return resolved;
}

export async function refreshJobVisitors(
  redis: VisitorRedis,
  config: CloudflareAnalyticsConfig,
  request = fetch,
  findJobs?: FindVisitorJobs,
) {
  const startedAt = Date.now();
  const counts = await fetchJobVisitorCounts(
    config,
    new Date(startedAt - DAY_MS),
    new Date(startedAt),
    request,
  );
  const byJob = findJobs
    ? await resolveJobVisitorCounts(counts, findJobs)
    : counts;
  return saveJobVisitorSnapshot(redis, JOB_VIEWS_24H_KEY, byJob, startedAt);
}

export function saveJobVisitorSnapshot(
  redis: VisitorRedis,
  key: string,
  counts: ReadonlyMap<string, number>,
  startedAt: number,
) {
  const snapshot = Object.fromEntries(
    Array.from(counts, ([id, visitors]) => [id, String(visitors)]),
  );
  return redis.eval(applySnapshot, {
    keys: [key],
    arguments: [
      String(startedAt),
      JSON.stringify(snapshot),
      crypto.randomUUID(),
      String(MAX_AGE_MS),
    ],
  });
}

export function readJobVisitors(
  fields: Record<string, string>,
  now: number,
  allowFraction = false,
) {
  const { _startedAt, _refreshedAt, _revision, ...scores } = fields;
  const refreshedAt = Number(_refreshedAt);
  if (
    !_revision ||
    !Number.isFinite(refreshedAt) ||
    now - refreshedAt >= MAX_AGE_MS
  ) {
    return undefined;
  }
  const counts = new Map<string, number>();
  for (const [id, value] of Object.entries(scores)) {
    const count = Number(value);
    if (
      count > 0 &&
      (allowFraction ? Number.isFinite(count) : Number.isSafeInteger(count))
    )
      counts.set(id, count);
  }
  return { revision: _revision, counts };
}

import type { createClient } from 'redis';
import { isSafeJobId } from '../../frontend/job-id.js';

export const JOB_VISITORS_24H_KEY = 'hodivo:jobs:visitors:24h:v1';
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

type AnalyticsConfig = { token: string; teamId: string; projectId: string };
type KnownJobPaths = (until: Date) => Promise<readonly string[]>;
const DEFAULT_FILTER = "startswith(requestPath,'/jobs/')";
const PATH_LIMIT = 100;

export async function fetchJobVisitorCounts(
  config: AnalyticsConfig,
  since: Date,
  until: Date,
  request = fetch,
  knownPaths?: KnownJobPaths,
) {
  const { counts, incomplete } = await fetchVisitorRows(
    config,
    since,
    until,
    request,
    DEFAULT_FILTER,
  );
  if (!incomplete) return counts;
  if (!knownPaths) throw new Error('Invalid or incomplete Analytics response');

  const missing = [...new Set(await knownPaths(until))].filter(
    (path) => isSafeJobId(path) && !counts.has(path),
  );
  for (let offset = 0; offset < missing.length; offset += 20) {
    const filter = missing
      .slice(offset, offset + 20)
      .map((path) => `requestPath eq '/jobs/${path.replaceAll("'", "''")}'`)
      .join(' or ');
    const batch = await fetchVisitorRows(config, since, until, request, filter);
    if (batch.incomplete)
      throw new Error('Invalid or incomplete Analytics response');
    for (const [path, count] of batch.counts) counts.set(path, count);
  }
  return counts;
}

async function fetchVisitorRows(
  config: AnalyticsConfig,
  since: Date,
  until: Date,
  request: typeof fetch,
  filter: string,
) {
  const query = new URLSearchParams({
    teamId: config.teamId,
    projectId: config.projectId,
    by: 'requestPath',
    since: since.toISOString(),
    until: until.toISOString(),
    filter,
    limit: String(PATH_LIMIT),
  });
  const response = await request(
    `https://api.vercel.com/v1/query/web-analytics/visits/aggregate?${query}`,
    {
      headers: { Authorization: `Bearer ${config.token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok)
    throw new Error(`Vercel Analytics returned HTTP ${response.status}`);
  const result: unknown = await response.json();
  if (
    !result ||
    typeof result !== 'object' ||
    !('data' in result) ||
    !Array.isArray(result.data)
  ) {
    throw new Error('Invalid Analytics response');
  }

  const counts = new Map<string, number>();
  const rows: unknown[] = result.data;
  let incomplete = rows.length >= PATH_LIMIT;
  for (const row of rows) {
    if (
      !row ||
      typeof row !== 'object' ||
      !('requestPath' in row) ||
      typeof row.requestPath !== 'string'
    ) {
      throw new Error('Invalid or incomplete Analytics response');
    }
    if (/^others$/i.test(row.requestPath)) {
      incomplete = true;
      continue;
    }
    const id = /^\/jobs\/([^/]+)$/.exec(row.requestPath)?.[1];
    if (!id || id !== id.trim() || !isSafeJobId(id)) continue;
    if (
      ['_startedAt', '_refreshedAt', '_revision'].includes(id) ||
      !('visitors' in row) ||
      typeof row.visitors !== 'number' ||
      !Number.isSafeInteger(row.visitors) ||
      row.visitors < 0 ||
      counts.has(id)
    ) {
      throw new Error('Invalid visitor count or duplicate job path');
    }
    counts.set(id, row.visitors);
  }

  return { counts, incomplete };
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
    // avoid double-counting visitors who opened both URLs.
    const canonical = slug && !jobIds.has(slug) ? counts.get(slug) : undefined;
    const visitors = canonical ?? counts.get(id);
    if (visitors !== undefined) resolved.set(id, visitors);
  }
  return resolved;
}

export async function refreshJobVisitors(
  redis: VisitorRedis,
  config: AnalyticsConfig,
  request = fetch,
  findJobs?: FindVisitorJobs,
  knownPaths?: KnownJobPaths,
) {
  const startedAt = Date.now();
  const counts = await fetchJobVisitorCounts(
    config,
    new Date(startedAt - DAY_MS),
    new Date(startedAt),
    request,
    knownPaths,
  );
  const byJob = findJobs
    ? await resolveJobVisitorCounts(counts, findJobs)
    : counts;
  return saveJobVisitorSnapshot(redis, JOB_VISITORS_24H_KEY, byJob, startedAt);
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

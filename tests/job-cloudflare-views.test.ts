import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fetchJobVisitorCounts,
  refreshJobVisitors,
} from '../src/lib/job-visitors.js';

const config = {
  token: 'fixture',
  accountId: 'account',
  hostname: 'hodivo.app',
};
const until = new Date('2026-12-17T12:00:00Z');
const since = new Date('2026-12-16T12:00:00Z');
const row = (path: string, count: number) => ({
  dimensions: { requestPath: '/jobs/' + path },
  count,
});
const response = (rows: ReturnType<typeof row>[]) =>
  Response.json({
    data: { viewer: { accounts: [{ rumPageloadEventsAdaptiveGroups: rows }] } },
  });

test('Cloudflare counts are scoped to Hodivo and canonical aliases win', async () => {
  const request: typeof fetch = async (url, options) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/graphql');
    const { query, variables } = JSON.parse(String(options?.body));
    assert.match(query, /count_DESC/);
    assert.deepEqual(variables.filter, {
      requestHost: 'hodivo.app',
      requestPath_like: '/jobs/%',
      datetime_geq: since.toISOString(),
      datetime_lt: until.toISOString(),
    });
    return response([row('canonical', 9), row('job-id', 7)]);
  };
  const counts = await fetchJobVisitorCounts(config, since, until, request);
  assert.deepEqual(
    [...counts],
    [
      ['canonical', 9],
      ['job-id', 7],
    ],
  );
  const redis = {
    eval: async (
      _script: string,
      options?: { keys?: string[]; arguments?: string[] },
    ) => {
      assert.deepEqual(options?.keys, ['hodivo:jobs:views:24h:v1']);
      assert.deepEqual(JSON.parse(options?.arguments?.[1] ?? ''), {
        'job-id': '9',
      });
      return 1;
    },
  };
  await refreshJobVisitors(
    redis,
    config,
    async () => response([row('canonical', 9), row('job-id', 7)]),
    async () => [{ id: 'job-id', slug: 'canonical' }],
  );
});

test('a capped Cloudflare response is re-read in disjoint path order', async () => {
  const first = Array.from({ length: 100 }, (_, i) =>
    row(String(i).padStart(3, '0'), 5),
  );
  let calls = 0;
  const counts = await fetchJobVisitorCounts(
    config,
    since,
    until,
    async (_url, options) => {
      const { query, variables } = JSON.parse(String(options?.body));
      assert.equal(variables.filter.datetime_lt, until.toISOString());
      calls++;
      if (calls === 1) return response(first);
      assert.match(query, /requestPath_ASC/);
      if (calls === 2) return response(first);
      assert.equal(variables.filter.requestPath_gt, '/jobs/099');
      return response([row('100', 3)]);
    },
  );
  assert.equal(calls, 3);
  assert.equal(counts.size, 101);
  assert.equal(counts.get('000'), 5);
  assert.equal(counts.get('100'), 3);
});

test('a failed Cloudflare refresh preserves the previous snapshot', async () => {
  let stored = { 'previous-job': 9 };
  const redis = {
    eval: async () => {
      stored = { 'previous-job': 0 };
      return 1;
    },
  };
  for (const request of [
    async () => new Response(null, { status: 503 }),
    async () =>
      Response.json({
        ...(await response([]).json()),
        errors: [{ message: 'private detail' }],
      }),
    async () =>
      response(
        Array.from({ length: 100 }, (_, i) =>
          row(String(i).padStart(3, '0'), 5),
        ),
      ),
  ]) {
    await assert.rejects(
      refreshJobVisitors(redis, config, request),
      /Cloudflare/,
    );
    assert.deepEqual(stored, { 'previous-job': 9 });
  }
});

test('worker dry run ranks mapped jobs without writes and ignores legacy traffic', async () => {
  const { refreshCloudflareJobViews } =
    await import('../src/lib/job-cloudflare-refresh.js');
  const keys: string[] = [];
  const redis = {
    eval: async () => assert.fail('Dry run wrote to Redis'),
    hGetAll: async (key: string) => {
      keys.push(key);
      return key.endsWith(':job-id') ? { '2026-12-17': '10:500' } : {};
    },
  };
  const job = {
    id: 'job-id',
    slug: 'canonical',
    publishedAt: new Date('2026-12-16'),
    applicationLastDate: null,
  };
  const result = await refreshCloudflareJobViews(
    redis,
    config,
    async () => [job],
    [job],
    until,
    true,
    async () =>
      response([row('canonical', 9), row('job-id', 7), row('missing', 4)]),
  );
  assert.deepEqual(keys, ['hodivo:jobs:views:daily:v1:job-id']);
  assert.ok('rankings' in result && result.rankings);
  assert.equal(result.returnedPaths, 3);
  assert.equal(result.matchedJobs, 1);
  assert.deepEqual(result.unmatchedPaths, ['/jobs/missing']);
  assert.equal(result.rankings[0].views24h, 9);
  assert.ok(result.rankings[0].score > 36 && result.rankings[0].score < 60);
});

test('failed daily coverage leaves both worker snapshots and history untouched', async () => {
  const { refreshCloudflareJobViews } =
    await import('../src/lib/job-cloudflare-refresh.js');
  const redis = {
    eval: async () => assert.fail('Failed refresh attempted a write'),
    hGetAll: async () => ({}),
  };
  await assert.rejects(
    refreshCloudflareJobViews(
      redis,
      config,
      async () => [],
      [],
      until,
      false,
      async (_url, options) => {
        const {
          variables: { filter },
        } = JSON.parse(String(options?.body));
        return filter.datetime_geq === '2026-12-16T18:30:00.000Z'
          ? Response.json({ errors: [{ message: 'fixture' }] })
          : response([]);
      },
    ),
    /Cloudflare Analytics returned GraphQL errors/,
  );
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fetchJobVisitorCounts,
  refreshJobVisitors,
} from '../src/lib/job-visitors.js';

test('reads a historical window by canonical job path', async () => {
  const since = new Date('2026-11-27T18:30:00Z');
  const until = new Date('2026-11-28T18:30:00Z');
  const request: typeof fetch = async (_input, options) => {
    const {
      variables: { filter },
    } = JSON.parse(String(options?.body));
    assert.equal(filter.datetime_geq, since.toISOString());
    assert.equal(filter.datetime_lt, until.toISOString());
    return cloudflareResponse([['railway-technician', 12]]);
  };

  const counts = await fetchJobVisitorCounts(
    { token: 'fixture', accountId: 'fixture', hostname: 'hodivo.app' },
    since,
    until,
    request,
  );

  assert.deepEqual([...counts], [['railway-technician', 12]]);
});

test('the refresh stores a canonical URL count under the database job ID', async () => {
  let snapshot: unknown;
  await refreshJobVisitors(
    {
      eval: async (_script, options) => {
        snapshot = JSON.parse(options!.arguments![1]);
        return 1;
      },
    },
    { token: 'fixture', accountId: 'fixture', hostname: 'hodivo.app' },
    async () =>
      cloudflareResponse([
        ['railway-technician', 30],
        ['job-123', 8],
      ]),
    async () => [{ id: 'job-123', slug: 'railway-technician' }],
  );

  assert.deepEqual(snapshot, { 'job-123': '30' });
});

test('refreshes a rolling 24-hour snapshot under job IDs and clears absent counts', async () => {
  const snapshots = new Map<string, Record<string, string>>();
  let hasTraffic = true;
  const request: typeof fetch = async (_input, options) => {
    const {
      variables: { filter },
    } = JSON.parse(String(options?.body));
    assert.equal(
      Date.parse(filter.datetime_lt) - Date.parse(filter.datetime_geq),
      86_400_000,
    );
    return cloudflareResponse(hasTraffic ? [['railway-technician', 30]] : []);
  };
  async function refresh() {
    await refreshJobVisitors(
      {
        eval: async (_script, options) => {
          snapshots.set(options!.keys![0], JSON.parse(options!.arguments![1]));
          return 1;
        },
      },
      { token: 'fixture', accountId: 'fixture', hostname: 'hodivo.app' },
      request,
      async () => [{ id: 'job-123', slug: 'railway-technician' }],
    );
  }

  await refresh();
  assert.deepEqual(snapshots.get('hodivo:jobs:views:24h:v1'), {
    'job-123': '30',
  });

  hasTraffic = false;
  await refresh();
  assert.deepEqual(snapshots.get('hodivo:jobs:views:24h:v1'), {});
});

function cloudflareResponse(paths: Array<[string, number]>) {
  return Response.json({
    data: {
      viewer: {
        accounts: [
          {
            rumPageloadEventsAdaptiveGroups: paths.map(([id, count]) => ({
              dimensions: { requestPath: '/jobs/' + id },
              count,
            })),
          },
        ],
      },
    },
  });
}

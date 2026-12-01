import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fetchJobVisitorCounts,
  refreshJobVisitors,
} from '../src/lib/job-visitors.js';

test('reads a historical window by canonical job path', async () => {
  const since = new Date('2026-11-27T18:30:00Z');
  const until = new Date('2026-11-28T18:30:00Z');
  const request: typeof fetch = async (input) => {
    const query = new URL(String(input)).searchParams;
    assert.equal(query.get('since'), since.toISOString());
    assert.equal(query.get('until'), until.toISOString());
    assert.equal(query.get('by'), 'requestPath');
    return Response.json({
      data: [{ requestPath: '/jobs/railway-technician', visitors: 12 }],
    });
  };

  const counts = await fetchJobVisitorCounts(
    { token: 'fixture', projectId: 'fixture', teamId: 'fixture' },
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
    { token: 'fixture', projectId: 'fixture', teamId: 'fixture' },
    async () =>
      Response.json({
        data: [
          { requestPath: '/jobs/railway-technician', visitors: 30 },
          { requestPath: '/jobs/job-123', visitors: 8 },
        ],
      }),
    async () => [{ id: 'job-123', slug: 'railway-technician' }],
  );

  assert.deepEqual(snapshot, { 'job-123': '30' });
});

test('refreshes a rolling 24-hour snapshot under job IDs and clears absent counts', async () => {
  const snapshots = new Map<string, Record<string, string>>();
  let hasTraffic = true;
  const request: typeof fetch = async (input) => {
    const query = new URL(String(input)).searchParams;
    const since = Date.parse(query.get('since') ?? '');
    const until = Date.parse(query.get('until') ?? '');
    assert.equal(until - since, 86_400_000);
    return Response.json({
      data: hasTraffic
        ? [{ requestPath: '/jobs/railway-technician', visitors: 30 }]
        : [],
    });
  };
  async function refresh() {
    await refreshJobVisitors(
      {
        eval: async (_script, options) => {
          snapshots.set(options!.keys![0], JSON.parse(options!.arguments![1]));
          return 1;
        },
      },
      { token: 'fixture', projectId: 'fixture', teamId: 'fixture' },
      request,
      async () => [{ id: 'job-123', slug: 'railway-technician' }],
      'last24Hours',
    );
  }

  await refresh();
  assert.deepEqual(snapshots.get('hodivo:jobs:visitors:24h:v1'), {
    'job-123': '30',
  });

  hasTraffic = false;
  await refresh();
  assert.deepEqual(snapshots.get('hodivo:jobs:visitors:24h:v1'), {});
});

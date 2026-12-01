import assert from 'node:assert/strict';
import test from 'node:test';
import { refreshDailyJobVisitors } from '../src/lib/job-visitor-daily-refresh.js';

test('refreshes IST days and preserves the final day of a closed job', async () => {
  const saved = new Map<string, number>();
  const windows: string[][] = [];
  const config = { token: 'fixture', projectId: 'fixture', teamId: 'fixture' };
  let todayVisitors = 12;
  const request: typeof fetch = async (input) => {
    const query = new URL(String(input)).searchParams;
    const since = query.get('since') ?? '';
    windows.push([since, query.get('until') ?? '']);
    const visitors = since === '2026-11-29T18:30:00.000Z' ? 20 : todayVisitors;
    return Response.json({
      data: [
        { requestPath: '/jobs/open-job', visitors },
        { requestPath: '/jobs/closed-job', visitors },
      ],
    });
  };
  async function refresh(now: Date) {
    await refreshDailyJobVisitors(
      {
        eval: async (_script, options) => {
          const [date, , visitors] = options!.arguments!;
          saved.set(options!.keys![0] + ':' + date, Number(visitors));
          return 1;
        },
      },
      config,
      async () => [
        {
          id: 'open',
          slug: 'open-job',
          publishedAt: new Date('2026-11-29'),
          applicationLastDate: null,
        },
        {
          id: 'closed',
          slug: 'closed-job',
          publishedAt: new Date('2026-11-29'),
          applicationLastDate: new Date('2026-11-30'),
        },
      ],
      now,
      request,
    );
  }

  await refresh(new Date('2026-12-01T04:00:00Z'));
  todayVisitors = 15;
  await refresh(new Date('2026-12-01T04:15:00Z'));

  assert.deepEqual(windows.slice(0, 2).sort(), [
    ['2026-11-29T18:30:00.000Z', '2026-11-30T18:30:00.000Z'],
    ['2026-11-30T18:30:00.000Z', '2026-12-01T04:00:00.000Z'],
  ]);
  assert.deepEqual([...saved.entries()].sort(), [
    ['hodivo:jobs:visitors:daily:v1:closed:2026-11-30', 20],
    ['hodivo:jobs:visitors:daily:v1:open:2026-11-30', 20],
    ['hodivo:jobs:visitors:daily:v1:open:2026-12-01', 15],
  ]);
});

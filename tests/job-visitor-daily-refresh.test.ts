import assert from 'node:assert/strict';
import test from 'node:test';
import {
  backfillDailyJobVisitors,
  refreshDailyJobVisitors,
} from '../src/lib/job-visitor-daily-refresh.js';

test('refreshes IST days and preserves the final day of a closed job', async () => {
  const saved = new Map<string, number>();
  const windows: string[][] = [];
  const config = {
    token: 'fixture',
    accountId: 'fixture',
    hostname: 'hodivo.app',
  };
  let todayVisitors = 12;
  const request: typeof fetch = async (_input, options) => {
    const {
      variables: { filter },
    } = JSON.parse(String(options?.body));
    const since = filter.datetime_geq;
    windows.push([since, filter.datetime_lt]);
    const visitors = since === '2026-11-29T18:30:00.000Z' ? 20 : todayVisitors;
    return cloudflareResponse(['/jobs/open-job', '/jobs/closed-job'], visitors);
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
    ['hodivo:jobs:views:daily:v1:closed:2026-11-30', 20],
    ['hodivo:jobs:views:daily:v1:open:2026-11-30', 20],
    ['hodivo:jobs:views:daily:v1:open:2026-12-01', 15],
  ]);
});

test('backfill imports completed days once per date and skips traffic outside publication and deadline', async () => {
  const saved = new Map<string, number>();
  const daysQueried: string[] = [];
  const request: typeof fetch = async (_input, options) => {
    const {
      variables: { filter },
    } = JSON.parse(String(options?.body));
    const since = filter.datetime_geq;
    daysQueried.push(since);
    return cloudflareResponse(['/jobs/job-a'], 20);
  };
  const redis = {
    hGetAll: () => Promise.resolve({}),
    eval: async (
      _script: string,
      options?: { arguments?: readonly string[] },
    ) => {
      const [date, , count] = options?.arguments ?? [];
      saved.set(date, Number(count));
      return 1;
    },
  };
  const config = {
    token: 'fixture',
    accountId: 'fixture',
    hostname: 'hodivo.app',
  };
  const findJobs = () =>
    Promise.resolve([
      {
        id: 'job-a',
        slug: null,
        publishedAt: new Date('2026-11-19T10:00:00Z'),
        applicationLastDate: new Date('2026-11-19T00:00:00Z'),
      },
    ]);
  const now = new Date('2026-12-01T04:00:00Z');
  await backfillDailyJobVisitors(
    redis,
    config,
    findJobs,
    '2026-11-18',
    '2026-11-20',
    now,
    request,
  );
  assert.deepEqual(daysQueried, [
    '2026-11-17T18:30:00.000Z',
    '2026-11-18T18:30:00.000Z',
    '2026-11-19T18:30:00.000Z',
  ]);
  assert.deepEqual([...saved], [['2026-11-19', 20]]);
  await assert.rejects(
    backfillDailyJobVisitors(
      redis,
      config,
      findJobs,
      '2026-11-20',
      '2026-12-01',
      now,
      request,
    ),
    /completed IST dates/,
  );
});

function cloudflareResponse(paths: string[], count: number) {
  return Response.json({
    data: {
      viewer: {
        accounts: [
          {
            rumPageloadEventsAdaptiveGroups: paths.map((requestPath) => ({
              dimensions: { requestPath },
              count,
            })),
          },
        ],
      },
    },
  });
}

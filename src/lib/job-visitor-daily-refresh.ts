import { indiaDateKey } from '../../frontend/india-date.js';
import { saveDailyJobVisitors } from './job-visitor-history.js';
import {
  fetchJobVisitorCounts,
  resolveJobVisitorCounts,
} from './job-visitors.js';

const DAY_MS = 86_400_000;

type VisitorJob = {
  id: string;
  slug: string | null;
  publishedAt: Date | null;
  applicationLastDate: Date | null;
};

type DailyRefresh = {
  redis: Parameters<typeof saveDailyJobVisitors>[0];
  config: Parameters<typeof fetchJobVisitorCounts>[0];
  findJobs: (paths: string[]) => Promise<ReadonlyArray<VisitorJob>>;
  request: typeof fetch;
  knownPaths?: Parameters<typeof fetchJobVisitorCounts>[4];
};

function indiaMidnight(date: string) {
  return new Date(`${date}T00:00:00+05:30`);
}

async function refreshDay(
  { redis, config, findJobs, request, knownPaths }: DailyRefresh,
  since: Date,
  until: Date,
  startedAt: number,
) {
  if (since.getTime() === until.getTime()) return;
  const date = indiaDateKey(since);
  const counts = await fetchJobVisitorCounts(
    config,
    since,
    until,
    request,
    knownPaths,
  );
  if (!counts.size) return;

  const jobs = await findJobs([...counts.keys()]);
  const byId = await resolveJobVisitorCounts(counts, () =>
    Promise.resolve(jobs),
  );
  await Promise.all(
    jobs.map(async ({ id, publishedAt, applicationLastDate }) => {
      const visitors = byId.get(id);
      if (
        visitors === undefined ||
        !publishedAt ||
        publishedAt >= until ||
        (applicationLastDate &&
          applicationLastDate.toISOString().slice(0, 10) < date)
      )
        return;

      await saveDailyJobVisitors(redis, id, date, visitors, startedAt);
    }),
  );
}

export async function refreshDailyJobVisitors(
  redis: DailyRefresh['redis'],
  config: DailyRefresh['config'],
  findJobs: DailyRefresh['findJobs'],
  now = new Date(),
  request = fetch,
  knownPaths?: DailyRefresh['knownPaths'],
) {
  const today = indiaMidnight(indiaDateKey(now));
  const yesterday = new Date(today.getTime() - DAY_MS);
  const options = { redis, config, findJobs, request, knownPaths };
  const results = await Promise.allSettled([
    refreshDay(options, yesterday, today, now.getTime()),
    refreshDay(options, today, now, now.getTime()),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason;
  }
}

export async function backfillDailyJobVisitors(
  redis: DailyRefresh['redis'],
  config: DailyRefresh['config'],
  findJobs: DailyRefresh['findJobs'],
  from: string,
  through: string,
  now = new Date(),
  request = fetch,
  knownPaths?: DailyRefresh['knownPaths'],
) {
  const start = indiaMidnight(from);
  const end = indiaMidnight(through);
  const validDate = (date: Date, input: string) =>
    Number.isFinite(date.getTime()) && indiaDateKey(date) === input;
  if (
    !validDate(start, from) ||
    !validDate(end, through) ||
    start > end ||
    through >= indiaDateKey(now)
  ) {
    throw new Error(
      'Invalid backfill range: use completed IST dates, YYYY-MM-DD',
    );
  }

  const options = { redis, config, findJobs, request, knownPaths };
  for (let day = start.getTime(); day <= end.getTime(); day += DAY_MS) {
    await refreshDay(
      options,
      new Date(day),
      new Date(day + DAY_MS),
      now.getTime(),
    );
  }
}

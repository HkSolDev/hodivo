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
  config: Parameters<typeof fetchJobVisitorCounts>[0];
  findJobs: (paths: string[]) => Promise<ReadonlyArray<VisitorJob>>;
  request: typeof fetch;
};

function indiaMidnight(date: string) {
  return new Date(`${date}T00:00:00+05:30`);
}

async function collectDay(
  { config, findJobs, request }: DailyRefresh,
  since: Date,
  until: Date,
) {
  if (since.getTime() === until.getTime()) return [];
  const date = indiaDateKey(since);
  const counts = await fetchJobVisitorCounts(config, since, until, request);
  if (!counts.size) return [];

  const jobs = await findJobs([...counts.keys()]);
  const byId = await resolveJobVisitorCounts(counts, () =>
    Promise.resolve(jobs),
  );
  return jobs.flatMap(({ id, publishedAt, applicationLastDate }) => {
    const count = byId.get(id);
    if (
      count === undefined ||
      !publishedAt ||
      publishedAt >= until ||
      (applicationLastDate &&
        applicationLastDate.toISOString().slice(0, 10) < date)
    )
      return [];
    return [{ id, date, count }];
  });
}

export async function collectDailyJobCounts(options: DailyRefresh, now: Date) {
  const today = indiaMidnight(indiaDateKey(now));
  const yesterday = new Date(today.getTime() - DAY_MS);
  const days = await Promise.all([
    collectDay(options, yesterday, today),
    collectDay(options, today, now),
  ]);
  return days.flat();
}

export async function saveDailyJobCounts(
  redis: Parameters<typeof saveDailyJobVisitors>[0],
  counts: Awaited<ReturnType<typeof collectDailyJobCounts>>,
  now: Date,
) {
  await Promise.all(
    counts.map(({ id, date, count }) =>
      saveDailyJobVisitors(redis, id, date, count, now.getTime()),
    ),
  );
}

export async function refreshDailyJobVisitors(
  redis: Parameters<typeof saveDailyJobVisitors>[0],
  config: DailyRefresh['config'],
  findJobs: DailyRefresh['findJobs'],
  now = new Date(),
  request = fetch,
) {
  const counts = await collectDailyJobCounts(
    { config, findJobs, request },
    now,
  );
  await saveDailyJobCounts(redis, counts, now);
}

export async function backfillDailyJobVisitors(
  redis: Parameters<typeof saveDailyJobVisitors>[0],
  config: DailyRefresh['config'],
  findJobs: DailyRefresh['findJobs'],
  from: string,
  through: string,
  now = new Date(),
  request = fetch,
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

  const options = { config, findJobs, request };
  for (let day = start.getTime(); day <= end.getTime(); day += DAY_MS) {
    const counts = await collectDay(
      options,
      new Date(day),
      new Date(day + DAY_MS),
    );
    await saveDailyJobCounts(redis, counts, now);
  }
}

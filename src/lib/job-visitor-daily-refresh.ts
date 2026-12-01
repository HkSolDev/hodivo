import { indiaDateKey } from '../../frontend/india-date.js';
import { saveDailyJobVisitors } from './job-visitor-history.js';
import {
  fetchJobVisitorCounts,
  resolveJobVisitorCounts,
} from './job-visitors.js';

type VisitorJob = {
  id: string;
  slug: string | null;
  publishedAt: Date | null;
  applicationLastDate: Date | null;
};

export async function refreshDailyJobVisitors(
  redis: Parameters<typeof saveDailyJobVisitors>[0],
  config: Parameters<typeof fetchJobVisitorCounts>[0],
  findJobs: (paths: string[]) => Promise<ReadonlyArray<VisitorJob>>,
  now = new Date(),
  request = fetch,
) {
  const today = new Date(`${indiaDateKey(now)}T00:00:00+05:30`);
  const yesterday = new Date(today.getTime() - 86_400_000);
  const results = await Promise.allSettled(
    [
      [yesterday, today],
      [today, now],
    ].map(async ([since, until]) => {
      if (since.getTime() === until.getTime()) return;
      const date = indiaDateKey(since);
      const counts = await fetchJobVisitorCounts(config, since, until, request);
      if (!counts.size) return;

      const jobs = await findJobs([...counts.keys()]);
      const byId = await resolveJobVisitorCounts(counts, () =>
        Promise.resolve(jobs),
      );
      for (const { id, publishedAt, applicationLastDate } of jobs) {
        const visitors = byId.get(id);
        if (
          visitors === undefined ||
          !publishedAt ||
          publishedAt >= until ||
          (applicationLastDate &&
            applicationLastDate.toISOString().slice(0, 10) < date)
        )
          continue;

        await saveDailyJobVisitors(redis, id, date, visitors, now.getTime());
      }
    }),
  );
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason;
  }
}

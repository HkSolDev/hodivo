import { jobTrendingScore } from './job-trending-score.js';

export function totalJobVisitors(days: Record<string, number>) {
  return Object.values(days).reduce((total, count) => total + count, 0);
}

export function summarizeJobVisitors(
  days: Record<string, number>,
  today: string,
  visitorsLast24Hours: number,
  ageDays?: number,
) {
  const todayMs = Date.parse(today);
  return {
    total: totalJobVisitors(days),
    score: jobTrendingScore(
      Object.entries(days).map(([date, visitors]) => ({
        visitors,
        daysAgo: (todayMs - Date.parse(date)) / 86_400_000,
      })),
      visitorsLast24Hours,
      ageDays,
    ),
  };
}

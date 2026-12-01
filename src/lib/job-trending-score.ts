const HALF_LIFE_DAYS = 3;
const RECENT_VISITOR_BONUS = 3;

export function jobTrendingScore(
  dailyCounts: ReadonlyArray<{ visitors: number; daysAgo: number }>,
  visitorsLast24Hours: number,
): number {
  const decayedVisitors = dailyCounts.reduce(
    (score, { visitors, daysAgo }) =>
      score + visitors * 2 ** (-daysAgo / HALF_LIFE_DAYS),
    0,
  );

  return decayedVisitors + RECENT_VISITOR_BONUS * visitorsLast24Hours;
}

const HALF_LIFE_DAYS = 3;
const RECENT_VISITOR_BONUS = 3;
const FRESHNESS_MAX_BOOST = 12;

export function jobFreshnessBoost(ageDays: number): number {
  if (!Number.isFinite(ageDays) || ageDays < 0) {
    return 0;
  }

  return FRESHNESS_MAX_BOOST * 2 ** (-ageDays / HALF_LIFE_DAYS);
}

export function jobTrendingScore(
  dailyCounts: ReadonlyArray<{ visitors: number; daysAgo: number }>,
  visitorsLast24Hours: number,
  ageDays?: number,
): number {
  const decayedVisitors = dailyCounts.reduce(
    (score, { visitors, daysAgo }) =>
      score + visitors * 2 ** (-daysAgo / HALF_LIFE_DAYS),
    0,
  );
  const freshness = ageDays === undefined ? 0 : jobFreshnessBoost(ageDays);

  return (
    decayedVisitors + RECENT_VISITOR_BONUS * visitorsLast24Hours + freshness
  );
}

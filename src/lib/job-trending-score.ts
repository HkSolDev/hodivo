const DAY_MS = 86_400_000;
const HALF_LIFE_DAYS = 3;
const RECENT_VISITOR_BONUS = 3;
const FRESHNESS_MAX_BOOST = 12;

/** Age in days since publication; negative values indicate future timestamps (0 boost). */
export function jobAgeDays(
  publishedAt: Date | null | undefined,
  nowMs: number,
): number | undefined {
  if (!(publishedAt instanceof Date)) return undefined;
  const publishedMs = publishedAt.getTime();
  if (!Number.isFinite(publishedMs) || !Number.isFinite(nowMs)) {
    return undefined;
  }
  return (nowMs - publishedMs) / DAY_MS;
}

export function jobFreshnessBoost(ageDays: number): number {
  if (!Number.isFinite(ageDays) || ageDays < 0) {
    return 0;
  }

  return FRESHNESS_MAX_BOOST * 2 ** (-ageDays / HALF_LIFE_DAYS);
}

/**
 * Resolve a post's ranking score: prefer the precomputed Redis snapshot score,
 * falling back to its live freshness boost when published after the last cron run.
 */
export function effectiveJobTrendingScore(
  id: string,
  publishedAt: Date | null | undefined,
  trendingScores: ReadonlyMap<string, number>,
  nowMs: number,
): number {
  const cached = trendingScores.get(id);
  if (cached !== undefined) return cached;
  const ageDays = jobAgeDays(publishedAt, nowMs);
  return ageDays === undefined ? 0 : jobFreshnessBoost(ageDays);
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

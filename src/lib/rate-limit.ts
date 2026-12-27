type RateBucket = {
  count: number;
  expiresAt: number;
};

const RATE_WINDOW_MS = 60_000;
const MAX_RATE_BUCKETS = 10_000;

export function createRateLimiter() {
  const buckets = new Map<string, RateBucket>();
  let nextCleanup = 0;

  return function consume(
    key: string,
    max: number,
  ): { allowed: boolean; retryAfter: number } {
    const now = Date.now();
    if (now >= nextCleanup) {
      for (const [storedKey, bucket] of buckets) {
        if (now >= bucket.expiresAt) buckets.delete(storedKey);
      }
      nextCleanup = now + RATE_WINDOW_MS;
    }

    const existing = buckets.get(key);
    if (!existing || now >= existing.expiresAt) {
      if (!existing && buckets.size >= MAX_RATE_BUCKETS) {
        return { allowed: false, retryAfter: 60 };
      }
      buckets.set(key, { count: 1, expiresAt: now + RATE_WINDOW_MS });
      return { allowed: true, retryAfter: 0 };
    }

    if (existing.count >= max) {
      return {
        allowed: false,
        retryAfter: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
      };
    }

    existing.count++;
    return { allowed: true, retryAfter: 0 };
  };
}

import type { CorporateJobState } from './types.js';

export const VISIBLE_DAYS = 14;
export const DAY_MS = 86_400_000;
const VISIBLE_MS = VISIBLE_DAYS * DAY_MS;

export function startOfUtcDay(now: Date) {
  return Math.floor(now.getTime() / DAY_MS) * DAY_MS;
}

// Counted from first publish only, so seeing a job again never extends it.
export function isPastVisibility(
  job: Pick<CorporateJobState, 'publishedAt'>,
  now: Date,
): boolean {
  return now.getTime() - job.publishedAt.getTime() >= VISIBLE_MS;
}

export function isVisible(
  job: Pick<CorporateJobState, 'status' | 'publishedAt'> & {
    closingDate?: Date | null;
  },
  now: Date,
): boolean {
  return (
    job.status === 'LIVE' &&
    job.publishedAt.getTime() <= now.getTime() &&
    !isPastVisibility(job, now) &&
    (!job.closingDate || job.closingDate.getTime() >= startOfUtcDay(now))
  );
}

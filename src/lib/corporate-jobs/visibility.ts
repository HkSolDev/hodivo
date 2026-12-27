import type { CorporateJobState } from './types.js';

export const VISIBLE_DAYS = 14;
const VISIBLE_MS = VISIBLE_DAYS * 86_400_000;

// Counted from first publish only, so seeing a job again never extends it.
export function isVisible(job: CorporateJobState, now: Date): boolean {
  return (
    job.status === 'LIVE' &&
    now.getTime() - job.publishedAt.getTime() < VISIBLE_MS
  );
}

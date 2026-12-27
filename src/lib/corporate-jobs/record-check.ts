import type { CheckResult, CorporateJobState } from './types.js';

// What one read of the company page does to a stored job.
export function recordCheck(
  job: CorporateJobState,
  result: CheckResult,
  now: Date,
): CorporateJobState {
  const checked = { ...job, lastCheckedAt: now };

  // A failed read is not proof the job closed, so only the count changes.
  if (result === 'FAILED') {
    return { ...checked, failedChecks: job.failedChecks + 1 };
  }

  // ponytail: one successful read without the job closes it. If company pages
  // drop jobs for a moment, require two misses in a row.
  if (result === 'GONE') {
    return {
      ...checked,
      status: 'REMOVED',
      removedAt: job.removedAt ?? now,
      failedChecks: 0,
    };
  }

  return {
    ...checked,
    status: job.status === 'REMOVED' ? 'LIVE' : job.status,
    removedAt: null,
    lastSeenAt: now,
    failedChecks: 0,
  };
}

// Pure rules for corporate jobs: no database, no network, so they test alone.

export const VISIBLE_DAYS = 14;

export type CheckResult = 'SEEN' | 'GONE' | 'FAILED';

export type CorporateJobState = {
  status: 'LIVE' | 'EXPIRED' | 'REMOVED';
  publishedAt: Date;
  lastSeenAt: Date;
  lastCheckedAt: Date;
  failedChecks: number;
  removedAt: Date | null;
};

export type CorporateJobIdentity = {
  companyId: string;
  employerJobId: string | null;
  sourceUrl: string;
  locationKey: string;
};

// LIVE and less than VISIBLE_DAYS since first publish.
export function isVisible(job: CorporateJobState, now: Date): boolean {
  throw new Error('not implemented');
}

// What one read of the company page does to a job. Only a successful read can
// close it (GONE); FAILED counts the failure and nothing else. A job seen again
// after REMOVED comes back LIVE with its first publishedAt; EXPIRED stays.
export function recordCheck(
  job: CorporateJobState,
  result: CheckResult,
  now: Date,
): CorporateJobState {
  throw new Error('not implemented');
}

// The stored job this one already is: same company and city, matched by
// employer job ID, or by source URL when an ID is missing on either side.
export function findExistingJob<T extends CorporateJobIdentity>(
  stored: T[],
  incoming: CorporateJobIdentity,
): T | undefined {
  throw new Error('not implemented');
}

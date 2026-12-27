import type { CorporateJobIdentity } from './types.js';

// The stored row this incoming job already is, if any. An ID match wins; the
// page address is trusted only when an ID is missing on either side, because
// two different IDs mean two different openings.
// ponytail: scans the list on every call. If one company reaches thousands of
// jobs and saving gets slow, index the stored rows in a Map once per run.
export function findExistingJob<T extends CorporateJobIdentity>(
  stored: T[],
  incoming: CorporateJobIdentity,
): T | undefined {
  const sameOpening = stored.filter(
    (job) =>
      job.companyId === incoming.companyId &&
      job.locationKey === incoming.locationKey,
  );

  const byId =
    incoming.employerJobId === null
      ? undefined
      : sameOpening.find((job) => job.employerJobId === incoming.employerJobId);

  // A reused page can hold rows for past openings, so the one seen latest owns
  // the address.
  return (
    byId ??
    sameOpening
      .filter(
        (job) =>
          job.sourceUrl === incoming.sourceUrl &&
          (job.employerJobId === null || incoming.employerJobId === null),
      )
      .sort(
        (a, b) =>
          (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0),
      )[0]
  );
}

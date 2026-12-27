// What to do with one checked job, given the company's stored rows. Pure, so
// every save rule is testable without a database.
import { findExistingJob } from './find-existing-job.js';
import type { CorporateJobIdentity } from './types.js';
import { DAY_MS, startOfUtcDay } from './visibility.js';

const MAX_POSTED_AGE_DAYS = 3;

type Incoming = CorporateJobIdentity & {
  postedDate: Date | null;
  closingDate: Date | null;
};

export function decideSave<T extends CorporateJobIdentity>(
  stored: T[],
  incoming: Incoming,
  now: Date,
):
  | { action: 'seen'; job: T }
  | { action: 'create' }
  | { action: 'reject'; reason: 'closed' | 'postedDate' } {
  // A job we hold is seen again whatever its dates say now.
  const job = findExistingJob(stored, incoming);
  if (job) return { action: 'seen', job };

  const today = startOfUtcDay(now);
  if (incoming.closingDate && incoming.closingDate.getTime() < today) {
    return { action: 'reject', reason: 'closed' };
  }
  if (incoming.postedDate) {
    const ageDays = (today - incoming.postedDate.getTime()) / DAY_MS;
    // One day ahead is allowed: the employer's date can be in a later timezone.
    if (ageDays > MAX_POSTED_AGE_DAYS || ageDays < -1) {
      return { action: 'reject', reason: 'postedDate' };
    }
  }
  return { action: 'create' };
}

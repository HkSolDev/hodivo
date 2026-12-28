// Takes down a job the automation no longer finds on the employer's side.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { recordSyncOutbox } from '../sync-outbox.js';
import { recordCheck } from './record-check.js';
import type { SaveResult } from './save-job.js';

export async function closeCorporateJob(
  db: PrismaClient,
  slug: string,
  now = new Date(),
): Promise<SaveResult> {
  return db.$transaction(async (tx): Promise<SaveResult> => {
    const job = await tx.corporateJob.findUnique({ where: { slug } });
    if (!job) return { outcome: 'rejected', errors: ['slug'] };
    // The row stays: saved jobs point to it, and a later sighting revives it.
    const { status, removedAt, lastCheckedAt, failedChecks } = recordCheck(
      job,
      'GONE',
      now,
    );
    await tx.corporateJob.update({
      where: { id: job.id },
      data: { status, removedAt, lastCheckedAt, failedChecks },
    });
    await recordSyncOutbox(tx, 'CORPORATE_COMPANY', job.companyId);
    return { outcome: 'updated' };
  });
}

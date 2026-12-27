// Saved and applied jobs. Primary database only: a person must see their own
// change at once.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { addInterest } from '../interests.js';
import { cardSelect, toCard } from './job-card.js';
import { isVisible } from './visibility.js';

export type Marks = { saved?: boolean; applied?: boolean };

export async function setTracking(
  db: PrismaClient,
  authUserId: string,
  jobId: string,
  marks: Marks,
  now = new Date(),
): Promise<{ saved: boolean; applied: boolean } | null> {
  return db.$transaction(async (tx) => {
    // Two clicks at once on one job take turns.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${authUserId}), hashtext(${jobId}))`;
    const where = { authUserId_jobId: { authUserId, jobId } };
    const old = await tx.corporateJobTracking.findUnique({ where });
    if (!old) {
      const job = await tx.corporateJob.findFirst({
        where: { id: jobId, company: { removalRequestedAt: null } },
        select: { id: true },
      });
      if (!job) return null;
    }
    // A mark not mentioned stays; a repeated one keeps its first time.
    const next = (want: boolean | undefined, had: Date | null | undefined) =>
      want === undefined ? (had ?? null) : want ? (had ?? now) : null;
    const data = {
      savedAt: next(marks.saved, old?.savedAt),
      appliedAt: next(marks.applied, old?.appliedAt),
    };
    const newlyMarked =
      (!old?.savedAt && !!data.savedAt) ||
      (!old?.appliedAt && !!data.appliedAt);
    if (!data.savedAt && !data.appliedAt) {
      await tx.corporateJobTracking.deleteMany({
        where: { authUserId, jobId },
      });
    } else {
      await tx.corporateJobTracking.upsert({
        where,
        create: { authUserId, jobId, ...data },
        update: data,
      });
      if (newlyMarked) await addInterest(tx, authUserId, 'CORPORATE');
    }
    return { saved: !!data.savedAt, applied: !!data.appliedAt };
  });
}

// ponytail: the newest 200, unpaged. Page it when someone keeps more than that.
export async function listTracking(
  db: PrismaClient,
  authUserId: string,
  now = new Date(),
) {
  const rows = await db.corporateJobTracking.findMany({
    // A company that asked to be removed is not shown here either.
    where: { authUserId, job: { company: { removalRequestedAt: null } } },
    include: {
      job: {
        select: {
          ...cardSelect,
          status: true,
          closingDate: true,
          applyUrl: true,
        },
      },
    },
    orderBy: { id: 'desc' },
    take: 200,
  });
  return rows.map(
    ({
      savedAt,
      appliedAt,
      job: { status, closingDate, applyUrl, ...job },
    }) => {
      const removed = !isVisible(
        { status, closingDate, publishedAt: job.publishedAt },
        now,
      );
      return {
        ...toCard(job),
        // Do not expose apply links for removed jobs.
        ...(removed ? {} : { applyUrl }),
        savedAt,
        appliedAt,
        // The page shows these as "Removed".
        removed,
      };
    },
  );
}

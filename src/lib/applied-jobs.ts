import { prisma } from '../db.js';
import { addInterest } from './interests.js';
import { publicJobPresentation } from './public-job-presentation.js';
import { publicFields, type PublicJob } from './public-jobs.js';
import { JOB_ID_REGEX } from './saved-jobs.js';
import {
  publishPendingOutbox,
  recordUserJobTrackingSyncOutbox,
} from './sync-outbox.js';

export interface AppliedJobItem extends PublicJob {
  appliedAt: string;
}

export interface AppliedJobsResult {
  data: AppliedJobItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

export type ApplyJobResult =
  | { ok: true; appliedAt: string }
  | { ok: false; error: string; status: number };

export async function listAppliedJobs(
  authUserId: string,
  page: number,
  pageSize = 20,
): Promise<AppliedJobsResult> {
  const boundedPage = Math.max(1, Math.min(page, 10_000));
  const boundedPageSize = Math.max(1, Math.min(pageSize, 100));

  return prisma.$transaction(
    async (db) => {
      const totalItems = await db.appliedJob.count({
        where: { authUserId },
      });

      const rows = await db.appliedJob.findMany({
        where: { authUserId },
        skip: (boundedPage - 1) * boundedPageSize,
        take: boundedPageSize,
        orderBy: [{ appliedAt: 'desc' }, { id: 'desc' }],
        include: {
          post: {
            select: publicFields,
          },
        },
      });

      const data: AppliedJobItem[] = rows.map((row) => ({
        ...publicJobPresentation(row.post),
        appliedAt: row.appliedAt.toISOString(),
      }));

      return {
        data,
        pagination: {
          page: boundedPage,
          pageSize: boundedPageSize,
          totalItems,
          totalPages: Math.ceil(totalItems / boundedPageSize),
        },
      };
    },
    { isolationLevel: 'RepeatableRead', maxWait: 10_000, timeout: 5000 },
  );
}

/**
 * Atomically records an applied job for the user (preserving the original
 * appliedAt on repeat calls) and removes any matching saved-job entry.
 */
export async function applyJobForUser(
  authUserId: string,
  jobId: string,
): Promise<ApplyJobResult> {
  if (!JOB_ID_REGEX.test(jobId)) {
    return { ok: false, error: 'Invalid job ID', status: 400 };
  }

  const result = await prisma.$transaction(async (db) => {
    // Serialize Save and Apply transitions for the same (authUserId, jobId) pair.
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${authUserId}), hashtext(${jobId}))`;

    const post = await db.post.findUnique({
      where: { id: jobId },
      select: { id: true },
    });

    if (!post) {
      return { ok: false as const, error: 'Job not found', status: 404 };
    }

    const created = await db.appliedJob.createMany({
      data: [{ authUserId, postId: jobId }],
      skipDuplicates: true,
    });
    if (created.count > 0) await addInterest(db, authUserId, 'GOVERNMENT');

    const applied = await db.appliedJob.findUniqueOrThrow({
      where: { authUserId_postId: { authUserId, postId: jobId } },
    });

    await db.savedJob.deleteMany({
      where: { authUserId, postId: jobId },
    });
    await recordUserJobTrackingSyncOutbox(db, authUserId);

    return { ok: true as const, appliedAt: applied.appliedAt.toISOString() };
  });
  if (result.ok) {
    await publishPendingOutbox({
      entityTypes: ['USER_JOB_TRACKING'],
    }).catch(() => {});
  }
  return result;
}

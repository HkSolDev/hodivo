import { publicJobPresentation } from './public-job-presentation.js';
import { prisma } from '../db.js';
import { addInterest } from './interests.js';
import { publicFields, type PublicJob } from './public-jobs.js';
import {
  publishPendingOutbox,
  recordUserJobTrackingSyncOutbox,
} from './sync-outbox.js';

export interface SavedJobItem extends PublicJob {
  savedAt: string;
}

export interface SavedJobsResult {
  data: SavedJobItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

export const JOB_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export async function listSavedJobs(
  authUserId: string,
  page: number,
  pageSize = 20,
): Promise<SavedJobsResult> {
  const boundedPage = Math.max(1, Math.min(page, 10_000));
  const boundedPageSize = Math.max(1, Math.min(pageSize, 100));

  return prisma.$transaction(
    async (db) => {
      const totalItems = await db.savedJob.count({
        where: { authUserId },
      });

      const rows = await db.savedJob.findMany({
        where: { authUserId },
        skip: (boundedPage - 1) * boundedPageSize,
        take: boundedPageSize,
        orderBy: [{ savedAt: 'desc' }, { id: 'desc' }],
        include: {
          post: {
            select: publicFields,
          },
        },
      });

      const data: SavedJobItem[] = rows.map((row) => ({
        ...publicJobPresentation(row.post),
        savedAt: row.savedAt.toISOString(),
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

export async function saveJobForUser(
  authUserId: string,
  jobId: string,
): Promise<
  { ok: true; savedAt: string } | { ok: false; error: string; status: number }
> {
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

    const alreadyApplied = await db.appliedJob.findUnique({
      where: { authUserId_postId: { authUserId, postId: jobId } },
      select: { id: true },
    });

    if (alreadyApplied) {
      return {
        ok: false as const,
        error: 'This job is already marked as applied.',
        status: 409,
      };
    }

    // A database conflict is a successful repeat save, including simultaneous first saves.
    const created = await db.savedJob.createMany({
      data: [{ authUserId, postId: jobId }],
      skipDuplicates: true,
    });
    if (created.count > 0) await addInterest(db, authUserId, 'GOVERNMENT');
    const saved = await db.savedJob.findUniqueOrThrow({
      where: { authUserId_postId: { authUserId, postId: jobId } },
    });
    await recordUserJobTrackingSyncOutbox(db, authUserId);

    return { ok: true as const, savedAt: saved.savedAt.toISOString() };
  });
  if (result.ok) {
    await publishUserTrackingBestEffort();
  }
  return result;
}

async function publishUserTrackingBestEffort() {
  await publishPendingOutbox({
    entityTypes: ['USER_JOB_TRACKING'],
  }).catch(() => {});
}

export async function deleteSavedJobForUser(
  authUserId: string,
  jobId: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (!JOB_ID_REGEX.test(jobId)) {
    return { ok: false, error: 'Invalid job ID', status: 400 };
  }

  const deleted = await prisma.$transaction(async (db) => {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${authUserId}), hashtext(${jobId}))`;
    const res = await db.savedJob.deleteMany({
      where: {
        authUserId,
        postId: jobId,
      },
    });
    if (res.count > 0) {
      await recordUserJobTrackingSyncOutbox(db, authUserId);
    }
    return res.count;
  });
  if (deleted > 0) {
    await publishUserTrackingBestEffort();
  }

  return { ok: true };
}

export async function getSavedJobStatus(
  authUserId: string,
  jobIds: string[],
): Promise<
  | { ok: true; savedIds: string[] }
  | { ok: false; error: string; status: number }
> {
  if (!Array.isArray(jobIds) || jobIds.length === 0) {
    return { ok: true, savedIds: [] };
  }

  if (jobIds.length > 50) {
    return {
      ok: false,
      error: 'A maximum of 50 job IDs can be queried at once',
      status: 400,
    };
  }

  const validIds: string[] = [];
  for (const id of jobIds) {
    if (typeof id !== 'string' || !JOB_ID_REGEX.test(id)) {
      return { ok: false, error: `Invalid job ID: ${String(id)}`, status: 400 };
    }
    validIds.push(id);
  }

  const found = await prisma.savedJob.findMany({
    where: {
      authUserId,
      postId: { in: validIds },
    },
    select: { postId: true },
  });

  return { ok: true, savedIds: found.map((f) => f.postId) };
}

import type { PrismaClient } from '../../generated/prisma/index.js';
import { publishPendingOutbox, recordSyncOutbox } from './sync-outbox.js';

export type ProgressItem = { courseId: string; itemId: string };
export class ProgressLimitError extends Error {}

export async function saveProgress(
  database: PrismaClient,
  authUserId: string,
  input: (ProgressItem & { done: boolean }) | ProgressItem[],
) {
  const result = await database.$transaction(async (tx) => {
    // Serialize the cap check across devices, including a user's first write.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'prep:' + authUserId}, 0))`;
    let imported = 0;
    if (Array.isArray(input)) {
      const { count } = await tx.prepProgress.createMany({
        data: input.map(({ courseId, itemId }) => ({
          authUserId,
          courseId,
          itemId,
          done: true,
        })),
        skipDuplicates: true,
      });
      if (!count) return { imported: 0 };
      imported = count;
    } else {
      const { done, courseId, itemId } = input;
      const key = { authUserId, courseId, itemId };
      await tx.prepProgress.upsert({
        where: { authUserId_courseId_itemId: key },
        create: { ...key, done },
        update: { done },
      });
    }
    if ((await tx.prepProgress.count({ where: { authUserId } })) > 5000)
      throw new ProgressLimitError();
    await recordSyncOutbox(tx, 'PREP_PROGRESS', authUserId);
    return Array.isArray(input) ? { imported } : input;
  });

  // Redis can be down after commit. The pending event is retryable.
  if (process.env.SYNC_REDIS_URL || process.env.JOBS_REDIS_URL)
    await publishPendingOutbox({
      database,
      entityTypes: ['PREP_PROGRESS'],
      entityId: authUserId,
    }).catch(() => undefined);
  return result;
}

export async function syncPrepProgress(
  authUserId: string,
  master: PrismaClient,
  slave: PrismaClient,
) {
  await slave.$transaction(
    async (tx) => {
      // Lock before the snapshot so a slower delivery cannot restore an older tick.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'prep:' + authUserId}, 0))`;
      const owner = await master.authUser.findUnique({
        where: { id: authUserId },
        select: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          image: true,
          createdAt: true,
          updatedAt: true,
          prepProgress: true,
        },
      });
      await tx.prepProgress.deleteMany({ where: { authUserId } });
      if (!owner) return;
      const { prepProgress, ...user } = owner;
      await tx.authUser.upsert({
        where: { id: authUserId },
        create: user,
        update: {},
      });
      if (prepProgress.length)
        await tx.prepProgress.createMany({ data: prepProgress });
    },
    { timeout: 30000 },
  );
}

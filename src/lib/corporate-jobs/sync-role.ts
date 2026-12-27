// Copies one role and its videos to the read database. Nothing is deleted:
// videos are kept for good.
import type { PrismaClient } from '../../../generated/prisma/index.js';

export async function syncCorporateRole(
  roleId: string,
  master: PrismaClient,
  slave: PrismaClient,
): Promise<void> {
  await slave.$transaction(
    async (tx) => {
      // Locked before the read, so an older read is never written last.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${roleId}))`;
      const role = await master.corporateRole.findUnique({
        where: { id: roleId },
        include: { videos: true },
      });
      if (!role) return;
      const { videos, ...data } = role;
      await tx.corporateRole.createMany({
        data: [data],
        skipDuplicates: true,
      });
      for (const video of videos) {
        await tx.corporatePrepVideo.upsert({
          where: { id: video.id },
          create: video,
          update: video,
        });
      }
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}

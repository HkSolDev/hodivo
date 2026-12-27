// Copies one role and its learning path to the read database. Nothing is
// deleted: retired and hidden rows are copied with their marks.
import type { PrismaClient } from '../../../generated/prisma/index.js';

export async function syncCorporateRole(
  roleId: string,
  master: PrismaClient,
  slave: PrismaClient,
): Promise<void> {
  await slave.$transaction(
    async (tx) => {
      // One lock for all roles, taken before the read: videos are shared, and
      // an older read must never be written last.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('corporate-prep'))`;
      const role = await master.corporateRole.findUnique({
        where: { id: roleId },
        include: {
          stages: {
            include: { videos: { include: { video: true } }, links: true },
          },
        },
      });
      if (!role) return;
      const { stages, ...data } = role;
      await tx.corporateRole.createMany({
        data: [data],
        skipDuplicates: true,
      });
      for (const { videos, links, ...stage } of stages) {
        await tx.corporateRoleStage.upsert({
          where: { id: stage.id },
          create: stage,
          update: stage,
        });
        for (const { video, ...place } of videos) {
          await tx.corporateVideo.upsert({
            where: { id: video.id },
            create: video,
            update: video,
          });
          await tx.corporateStageVideo.upsert({
            where: { id: place.id },
            create: place,
            update: place,
          });
        }
        for (const link of links) {
          await tx.corporateStageLink.upsert({
            where: { id: link.id },
            create: link,
            update: link,
          });
        }
      }
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}

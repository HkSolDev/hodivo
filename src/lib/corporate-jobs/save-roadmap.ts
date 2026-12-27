// Writes a role's learning path. What was sent is the path as it now stands:
// anything no longer in it is retired, never deleted.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { recordSyncOutbox } from '../sync-outbox.js';
import type { ParsedRoadmap } from './parse-roadmap.js';
import { lockPrep } from './prep-lock.js';
import { queueVideoRoles } from './queue-video-roles.js';
import { roleKey } from './role-key.js';
import type { SaveResult } from './save-job.js';

export async function saveRoadmap(
  db: PrismaClient,
  roadmap: ParsedRoadmap,
  now = new Date(),
): Promise<SaveResult> {
  return db.$transaction(
    async (tx): Promise<SaveResult> => {
      await lockPrep(tx);
      // Only roles that jobs have brought in, so a path is never unlinked.
      const role = await tx.corporateRole.findUnique({
        where: {
          field_key: { field: roadmap.field, key: roleKey(roadmap.role) },
        },
        include: { stages: { select: { id: true } } },
      });
      if (!role) return { outcome: 'rejected', errors: ['role'] };

      await tx.corporateRoleStage.updateMany({
        where: {
          roleId: role.id,
          key: { notIn: roadmap.stages.map((stage) => stage.key) },
          retiredAt: null,
        },
        data: { retiredAt: now },
      });

      for (const [position, sent] of roadmap.stages.entries()) {
        const { videos, links, key, ...text } = sent;
        const data = { ...text, position, retiredAt: null };
        const stage = await tx.corporateRoleStage.upsert({
          where: { roleId_key: { roleId: role.id, key } },
          create: { ...data, roleId: role.id, key },
          update: data,
        });

        const videoIds: string[] = [];
        for (const [index, { why, tier, ...about }] of videos.entries()) {
          const fresh = { ...about, refreshedAt: now };
          // hiddenAt is not in the update, so a hidden video stays hidden.
          const video = await tx.corporateVideo.upsert({
            where: { youtubeId: about.youtubeId },
            create: fresh,
            update: fresh,
          });
          videoIds.push(video.id);
          const place = { why, tier, position: index, retiredAt: null };
          await tx.corporateStageVideo.upsert({
            where: {
              stageId_videoId: { stageId: stage.id, videoId: video.id },
            },
            create: { ...place, stageId: stage.id, videoId: video.id },
            update: place,
          });
          await queueVideoRoles(tx, video.id);
        }
        await tx.corporateStageVideo.updateMany({
          where: {
            stageId: stage.id,
            videoId: { notIn: videoIds },
            retiredAt: null,
          },
          data: { retiredAt: now },
        });

        for (const [index, link] of links.entries()) {
          const place = { ...link, position: index, retiredAt: null };
          await tx.corporateStageLink.upsert({
            where: { stageId_url: { stageId: stage.id, url: link.url } },
            create: { ...place, stageId: stage.id },
            update: place,
          });
        }
        await tx.corporateStageLink.updateMany({
          where: {
            stageId: stage.id,
            url: { notIn: links.map((link) => link.url) },
            retiredAt: null,
          },
          data: { retiredAt: now },
        });
      }
      await recordSyncOutbox(tx, 'CORPORATE_ROLE', role.id);
      return { outcome: role.stages.length ? 'updated' : 'created' };
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}

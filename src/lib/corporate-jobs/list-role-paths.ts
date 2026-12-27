// Every stored role with its whole learning path, so the automation can resend
// it without retiring anything it left out.
import type { PrismaClient } from '../../../generated/prisma/index.js';

export async function listRolePaths(db: PrismaClient) {
  const roles = await db.corporateRole.findMany({
    select: {
      field: true,
      name: true,
      stages: {
        where: { retiredAt: null },
        orderBy: { position: 'asc' },
        select: {
          key: true,
          title: true,
          summary: true,
          whyItMatters: true,
          skills: true,
          checkpoint: true,
          videos: {
            where: { retiredAt: null },
            orderBy: { position: 'asc' },
            select: {
              why: true,
              tier: true,
              video: {
                select: {
                  youtubeId: true,
                  title: true,
                  channelTitle: true,
                  thumbnailUrl: true,
                  language: true,
                  durationSeconds: true,
                  refreshedAt: true,
                  hiddenAt: true,
                },
              },
            },
          },
          links: {
            where: { retiredAt: null },
            orderBy: { position: 'asc' },
            select: {
              type: true,
              title: true,
              source: true,
              url: true,
              why: true,
              tier: true,
            },
          },
        },
      },
    },
    orderBy: [{ field: 'asc' }, { name: 'asc' }],
  });

  return roles.map((role) => ({
    field: role.field,
    name: role.name,
    stages: role.stages.map((stage) => ({
      key: stage.key,
      title: stage.title,
      summary: stage.summary,
      whyItMatters: stage.whyItMatters,
      skills: stage.skills,
      checkpoint: stage.checkpoint,
      videos: stage.videos.map(({ why, tier, video }) => ({
        why,
        tier,
        video: {
          youtubeId: video.youtubeId,
          title: video.title,
          channelTitle: video.channelTitle,
          thumbnailUrl: video.thumbnailUrl,
          language: video.language,
          durationSeconds: video.durationSeconds,
          refreshedAt: video.refreshedAt,
          hidden: video.hiddenAt !== null,
        },
      })),
      links: stage.links.map(({ type, title, source, url, why, tier }) => ({
        type,
        title,
        source,
        url,
        why,
        tier,
      })),
    })),
  }));
}

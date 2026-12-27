// The prepare pages: the roles, and one role's learning path.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { cardSelect, toCard } from './job-card.js';
import { roleSlug } from './role-slug.js';
import { visibleWhere } from './visible-where.js';

const shownVideos = { retiredAt: null, video: { hiddenAt: null } };
// A stage whose videos are all hidden and has no reading would be empty.
export const shownStages = {
  retiredAt: null,
  OR: [
    { videos: { some: shownVideos } },
    { links: { some: { retiredAt: null } } },
  ],
};

export async function listRoles(db: PrismaClient, now = new Date()) {
  const roles = await db.corporateRole.findMany({
    where: { stages: { some: shownStages } },
    select: {
      id: true,
      field: true,
      name: true,
      _count: {
        select: {
          stages: { where: shownStages },
          jobs: { where: visibleWhere(now) },
        },
      },
    },
    orderBy: [{ field: 'asc' }, { name: 'asc' }],
  });
  return roles.map((role) => ({
    name: role.name,
    field: role.field,
    slug: roleSlug(role),
    stages: role._count.stages,
    jobs: role._count.jobs,
  }));
}

export async function readRolePath(
  db: PrismaClient,
  id: string,
  now = new Date(),
) {
  const role = await db.corporateRole.findUnique({
    where: { id },
    include: {
      stages: {
        where: shownStages,
        orderBy: { position: 'asc' },
        include: {
          videos: {
            where: shownVideos,
            orderBy: { position: 'asc' },
            include: { video: true },
          },
          links: { where: { retiredAt: null }, orderBy: { position: 'asc' } },
        },
      },
      jobs: {
        where: visibleWhere(now),
        select: cardSelect,
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        take: 10,
      },
    },
  });
  if (!role) return null;
  return {
    name: role.name,
    field: role.field,
    slug: roleSlug(role),
    stages: role.stages.map((stage) => ({
      key: stage.key,
      title: stage.title,
      summary: stage.summary,
      whyItMatters: stage.whyItMatters,
      skills: stage.skills,
      checkpoint: stage.checkpoint,
      videos: stage.videos.map(({ why, tier, video }) => ({
        youtubeId: video.youtubeId,
        title: video.title,
        channelTitle: video.channelTitle,
        thumbnailUrl: video.thumbnailUrl,
        language: video.language,
        durationSeconds: video.durationSeconds,
        why,
        tier,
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
    jobs: role.jobs.map(toCard),
  };
}

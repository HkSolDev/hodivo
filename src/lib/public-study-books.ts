import type { Prisma } from '../../generated/prisma/index.js';

export const studyBooksSelect = {
  orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  select: {
    reason: true,
    resource: {
      select: {
        title: true,
        offers: {
          where: { active: true, providerKey: 'amazon' },
          orderBy: { verifiedAt: 'desc' },
          take: 1,
          select: { destinationUrl: true },
        },
      },
    },
  },
} satisfies Prisma.Post$studyRecommendationsArgs;

type SavedBook = {
  reason: string;
  resource: { title: string; offers: { destinationUrl: string }[] };
};

export function toStudyBooks(saved: SavedBook[] = []) {
  return saved.flatMap(({ reason, resource }) => {
    const url = resource.offers[0]?.destinationUrl;
    return url ? [{ title: resource.title, reason, url }] : [];
  });
}

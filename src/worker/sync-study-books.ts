import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';

export async function readStudyBooks(
  master: Pick<PrismaClient, 'postStudyRecommendation'>,
  postIds: string[],
) {
  if (!postIds.length || !master.postStudyRecommendation) return [];
  return master.postStudyRecommendation.findMany({
    where: { postId: { in: postIds } },
    include: {
      resource: { include: { offers: { include: { provider: true } } } },
    },
  });
}

export async function writeStudyBooks(
  slave: Prisma.TransactionClient | PrismaClient,
  postIds: string[],
  books: Awaited<ReturnType<typeof readStudyBooks>>,
): Promise<void> {
  if (!postIds.length || !slave.postStudyRecommendation) return;
  for (const { resource, ...link } of books) {
    const { offers, ...resourceRow } = resource;
    await slave.studyResource.upsert({
      where: { id: resourceRow.id },
      create: resourceRow,
      update: resourceRow,
    });
    for (const { provider, ...offer } of offers) {
      await slave.studyResourceProvider.upsert({
        where: { key: provider.key },
        create: provider,
        update: provider,
      });
      await slave.studyResourceOffer.upsert({
        where: { id: offer.id },
        create: offer,
        update: offer,
      });
    }
    await slave.postStudyRecommendation.upsert({
      where: {
        postId_resourceId: {
          postId: link.postId,
          resourceId: link.resourceId,
        },
      },
      create: link,
      update: link,
    });
  }
  // Drop links that no longer exist on the primary.
  await slave.postStudyRecommendation.deleteMany({
    where: {
      postId: { in: postIds },
      NOT: {
        OR: books.map(({ postId, resourceId }) => ({ postId, resourceId })),
      },
    },
  });
}

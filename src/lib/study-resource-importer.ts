import type { PrismaClient } from '../../generated/prisma/index.js';
import { buildAmazonProductUrl } from './affiliate-recommendations.js';
import { ImportRequestError } from './researched-jobs-validation.js';
import { recordSourceSyncOutbox } from './sync-outbox.js';
import type { StudyRecommendationInput } from './study-resource-validation.js';

const PROVIDER_KEY = 'amazon';

export async function saveStudyRecommendation(
  database: PrismaClient,
  input: StudyRecommendationInput,
  amazonTag: string,
): Promise<{ resourceId: string }> {
  const destinationUrl = buildAmazonProductUrl(input.asin, amazonTag);
  if (!destinationUrl) {
    throw new ImportRequestError(400, 'asin must be a valid Amazon ID.');
  }
  return database.$transaction(async (tx) => {
    const post = await tx.post.findUnique({
      where: { id: input.postId },
      select: { id: true, sourceId: true },
    });
    if (!post) throw new ImportRequestError(404, 'No job has this postId.');

    await tx.studyResourceProvider.upsert({
      where: { key: PROVIDER_KEY },
      update: {},
      create: { key: PROVIDER_KEY, name: 'Amazon' },
    });

    // The Amazon ID identifies a book, so sending it again reuses the same row.
    const offerKey = {
      providerKey_offerKey: { providerKey: PROVIDER_KEY, offerKey: input.asin },
    };
    const offer = await tx.studyResourceOffer.upsert({
      where: offerKey,
      update: { destinationUrl, active: true, verifiedAt: new Date() },
      create: {
        offerKey: input.asin,
        productId: input.asin,
        destinationUrl,
        verifiedAt: new Date(),
        provider: { connect: { key: PROVIDER_KEY } },
        resource: { create: { title: input.title, category: 'BOOK' } },
      },
      select: { resourceId: true },
    });

    const link = { postId: post.id, resourceId: offer.resourceId };
    const shown = { reason: input.reason, position: input.position };
    await tx.postStudyRecommendation.upsert({
      where: { postId_resourceId: link },
      update: shown,
      create: { ...link, ...shown },
    });
    await recordSourceSyncOutbox(tx, post.sourceId);
    return { resourceId: offer.resourceId };
  });
}

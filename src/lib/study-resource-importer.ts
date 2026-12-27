import type { PrismaClient } from '../../generated/prisma/index.js';
import {
  buildAmazonProductUrl,
  buildAmazonSearchUrl,
} from './affiliate-recommendations.js';
import { ImportRequestError } from './researched-jobs-validation.js';
import { recordSourceSyncOutbox } from './sync-outbox.js';
import type { StudyRecommendationInput } from './study-resource-validation.js';

const PROVIDER_KEY = 'amazon';

export async function saveStudyRecommendation(
  database: PrismaClient,
  input: StudyRecommendationInput,
  amazonTag: string,
): Promise<{ resourceId: string }> {
  const destinationUrl = input.asin
    ? buildAmazonProductUrl(input.asin, amazonTag)
    : buildAmazonSearchUrl(input.searchQuery ?? '', amazonTag);
  if (!destinationUrl) {
    throw new ImportRequestError(400, 'No Amazon link can be built.');
  }
  const listing = input.asin ?? `search:${input.searchQuery?.toLowerCase()}`;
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

    // The Amazon ID, or else the search words, identifies a product, so sending it again reuses the row.
    const offerKey = {
      providerKey_offerKey: { providerKey: PROVIDER_KEY, offerKey: listing },
    };
    const offer = await tx.studyResourceOffer.upsert({
      where: offerKey,
      update: { destinationUrl, active: true, verifiedAt: new Date() },
      create: {
        offerKey: listing,
        productId: input.asin,
        searchQuery: input.searchQuery,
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

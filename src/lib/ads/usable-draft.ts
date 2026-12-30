import { prisma } from '../../db.js';
import { adUuid, getAdDraftCutoff } from '../ad-artwork.js';

// A draft can become an ad while it is owned, unsubmitted, unexpired and still
// has its image. Writers repeat this filter when they commit.
export function usableDraftWhere(authUserId: string, draftId: string) {
  return {
    authUserId,
    draftId,
    submittedAt: null,
    artworkRemovedAt: null,
    updatedAt: { gt: getAdDraftCutoff() },
  };
}

// `artworkKey` is null for a text ad. An image ad without one is unusable.
export async function findUsableDraft(authUserId: string, draftId: string) {
  const draft = await prisma.adDraft.findFirst({
    where: usableDraftWhere(authUserId, draftId),
    select: { creative: true, updatedAt: true },
  });
  const creative = draft?.creative;
  if (!creative || typeof creative !== 'object' || Array.isArray(creative))
    return null;
  const { artworkKey: savedKey, ...details } = creative;
  const hasArtwork = creative.format === 'image';
  const artworkKey =
    hasArtwork && typeof savedKey === 'string' && adUuid.test(savedKey)
      ? savedKey
      : null;
  if (hasArtwork && !artworkKey) return null;
  return {
    updatedAt: draft.updatedAt,
    draftCreative: creative,
    campaignCreative: { ...details, hasArtwork },
    artworkKey,
  };
}

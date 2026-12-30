import type { Prisma } from '../../../generated/prisma/index.js';
import { prisma } from '../../db.js';
import { adUuid, getAdDraftCutoff } from '../ad-artwork.js';

// A draft can become an ad while it is owned, unsubmitted, unexpired and still
// has its image.
function usableDraftWhere(authUserId: string, draftId: string) {
  return {
    authUserId,
    draftId,
    submittedAt: null,
    artworkRemovedAt: null,
    updatedAt: { gt: getAdDraftCutoff() },
  };
}

// Locks the draft until the transaction ends if it is still usable and unchanged
// since it was read (every save changes updatedAt). Creating and editing a campaign
// both take this lock, so one draft cannot feed two campaigns.
export async function lockUnchangedDraft(
  tx: Prisma.TransactionClient,
  authUserId: string,
  draftId: string,
  updatedAt: Date,
) {
  const { count } = await tx.adDraft.updateMany({
    where: { ...usableDraftWhere(authUserId, draftId), AND: { updatedAt } },
    data: { updatedAt },
  });
  return count > 0;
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

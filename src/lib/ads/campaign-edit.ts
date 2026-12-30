import { randomUUID } from 'node:crypto';
import { prisma } from '../../db.js';
import { adUuid, copyAdDraftArtworkToCampaign } from '../ad-artwork.js';
import {
  campaignSummary,
  cleanupUncommittedCampaignArtwork,
} from '../ad-campaign.js';
import {
  runOwnerTransition,
  type CampaignTransitionResult,
} from '../ad-campaign-state.js';
import { findUsableDraft, usableDraftWhere } from './usable-draft.js';

export function parseCampaignEdit(body: unknown) {
  if (!body || typeof body !== 'object' || Object.keys(body).length !== 1)
    return null;
  if (!('draftId' in body)) return null;
  const { draftId } = body;
  return typeof draftId === 'string' && adUuid.test(draftId) ? draftId : null;
}

// Replaces what a campaign shows with one of the owner's drafts. The image is
// copied to a new file first, so until the commit the old ad is untouched.
export async function applyDraftToCampaign(
  authUserId: string,
  campaignId: string,
  draftId: string,
): Promise<CampaignTransitionResult> {
  const campaign = await prisma.adCampaign.findFirst({
    where: { id: campaignId, authUserId, deletedAt: null },
    include: { paymentOrder: { select: { providerOrderId: true } } },
  });
  if (!campaign) return { ok: false, reason: 'not_found' };
  // The draft remembers its campaign, so a retry that arrives after a newer edit
  // still succeeds without bringing the older ad back.
  const isApplied = async () =>
    (await prisma.adDraft.count({
      where: {
        authUserId,
        draftId,
        creative: { path: ['appliedToCampaign'], equals: campaignId },
      },
    })) > 0;
  if (await isApplied())
    return { ok: true, campaign: campaignSummary(campaign) };
  if (campaign.deliveryState === 'rejected')
    return { ok: false, reason: 'conflict' };

  const draft = await findUsableDraft(authUserId, draftId);
  // A twin request may have applied the draft since the check above.
  const unavailable = async (): Promise<CampaignTransitionResult> =>
    (await isApplied())
      ? applyDraftToCampaign(authUserId, campaignId, draftId)
      : { ok: false, reason: 'draft_unavailable' };
  if (!draft) return unavailable();

  const artworkFile = draft.artworkKey && randomUUID();
  let result: CampaignTransitionResult | undefined;
  try {
    if (draft.artworkKey && artworkFile)
      await copyAdDraftArtworkToCampaign(
        authUserId,
        draftId,
        draft.artworkKey,
        campaignId,
        artworkFile,
      );
    result = await runOwnerTransition(
      authUserId,
      campaignId,
      async (tx, locked) => {
        if (locked.deliveryState === 'rejected')
          return { ok: false, reason: 'conflict' };
        // Every draft save changes updatedAt, so this also refuses a draft that
        // changed while its image was being copied.
        const claimed = await tx.adDraft.updateMany({
          where: {
            ...usableDraftWhere(authUserId, draftId),
            AND: { updatedAt: draft.updatedAt },
          },
          data: {
            submittedAt: new Date(),
            creative: { ...draft.draftCreative, appliedToCampaign: campaignId },
          },
        });
        if (!claimed.count) return { ok: false, reason: 'draft_unavailable' };
        return {
          ok: true,
          data: {
            creative: {
              ...draft.campaignCreative,
              ...(artworkFile && { artworkFile }),
            },
          },
        };
      },
    );
  } finally {
    if (artworkFile && !result?.ok)
      await cleanupUncommittedCampaignArtwork(
        authUserId,
        campaignId,
        artworkFile,
      );
  }
  return !result.ok && result.reason === 'draft_unavailable'
    ? unavailable()
    : result;
}

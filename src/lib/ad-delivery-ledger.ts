import { decideAdDeliveryCharge } from '../../lib/advertise/ad-delivery-charge.js';
import { VIEW_COST_PAISE } from '../../lib/advertise/campaign-budget.js';
import { prisma } from '../db.js';
import { adUuid, FIRST_CAMPAIGN_FILE } from './ad-artwork.js';
import { publishAdvertiserChanges } from './ad-replica.js';
import { recordSyncOutbox } from './sync-outbox.js';

type DeliveryEvent = 'view' | 'click';

// `shown` keeps the ad's link and image as this visitor sees them, because the ad
// may be edited while it is on their screen. The ad was read from the replica, so an
// image that is no longer current here is refused: the cleanup may have removed it.
export async function issueAdDelivery(
  campaignId: string,
  placement: string,
  expiresAt: Date,
  shown: { destinationUrl?: string; artworkFile?: string } = {},
) {
  if (
    !adUuid.test(campaignId) ||
    !/^[a-z][a-z0-9-]{0,63}$/.test(placement) ||
    !(expiresAt.getTime() > Date.now())
  )
    return null;

  const artworkFile = shown.artworkFile ?? null;
  return prisma.$transaction(async (tx) => {
    const [campaign] = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "AdCampaign"
      WHERE "id" = ${campaignId}::uuid
        AND "deliveryState" = 'active'
        AND "deletedAt" IS NULL
        AND "fundedPaise" - "spentPaise" >= ${BigInt(VIEW_COST_PAISE)}
        AND (${artworkFile}::text IS NULL OR (
          "artworkRemovedAt" IS NULL
          AND "creative"->>'hasArtwork' = 'true'
          AND COALESCE("creative"->>'artworkFile', ${FIRST_CAMPAIGN_FILE}) = ${artworkFile}::text
        ))
      FOR UPDATE
    `;
    if (!campaign) return null;

    return tx.adDelivery.create({
      data: { campaignId, placement, expiresAt, ...shown },
      select: { id: true, expiresAt: true },
    });
  });
}

export async function recordAdDeliveryEvent(
  deliveryId: string,
  event: DeliveryEvent,
  allowedCampaignId?: string,
) {
  if (
    !adUuid.test(deliveryId) ||
    (allowedCampaignId !== undefined && !adUuid.test(allowedCampaignId))
  ) {
    return null;
  }

  const result = await prisma.$transaction(async (tx) => {
    let targetCampaignId = allowedCampaignId;
    if (targetCampaignId === undefined) {
      const lookup = await tx.adDelivery.findUnique({
        where: { id: deliveryId },
        select: { campaignId: true },
      });
      if (!lookup) return null;
      targetCampaignId = lookup.campaignId;
    }

    const [campaign] = await tx.$queryRaw<
      {
        authUserId: string;
        fundedPaise: bigint;
        spentPaise: bigint;
        deliveryState: string;
        deletedAt: Date | null;
      }[]
    >`
      SELECT "authUserId", "fundedPaise", "spentPaise", "deliveryState", "deletedAt"
      FROM "AdCampaign"
      WHERE "id" = ${targetCampaignId}::uuid
      FOR UPDATE
    `;
    if (!campaign) return null;

    const delivery = await tx.adDelivery.findFirst({
      where: { id: deliveryId, campaignId: targetCampaignId },
    });
    const now = new Date();
    if (!delivery || delivery.expiresAt <= now) return null;

    if (campaign.deletedAt !== null || campaign.deliveryState !== 'active') {
      return {
        outcome: 'rejected' as const,
        chargePaise: 0n,
        authUserId: campaign.authUserId,
        campaignId: targetCampaignId,
        placement: delivery.placement,
        deliveryState:
          campaign.deletedAt !== null
            ? ('deleted' as const)
            : campaign.deliveryState,
      };
    }

    const decision = decideAdDeliveryCharge(
      event,
      {
        viewCounted: delivery.viewedAt !== null,
        clickCounted: delivery.clickedAt !== null,
      },
      campaign.fundedPaise - campaign.spentPaise,
    );

    if (decision.outcome === 'counted') {
      // The campaign lock serializes all mutations of its delivery rows and budget.
      await tx.adDelivery.update({
        where: { id: deliveryId },
        data: event === 'view' ? { viewedAt: now } : { clickedAt: now },
      });
      await tx.adCampaign.update({
        where: { id: targetCampaignId },
        data: {
          spentPaise: { increment: decision.chargePaise },
          ...(event === 'view'
            ? { qualifiedViews: { increment: 1 } }
            : { qualifiedClicks: { increment: 1 } }),
        },
      });
      await recordSyncOutbox(tx, 'ADVERTISER', campaign.authUserId);
    }

    return {
      ...decision,
      authUserId: campaign.authUserId,
      campaignId: targetCampaignId,
      placement: delivery.placement,
      deliveryState: 'active' as const,
    };
  });

  if (!result) return null;
  const { authUserId, ...decision } = result;
  if (decision.outcome === 'counted')
    await publishAdvertiserChanges(authUserId);
  return decision;
}

import type { Prisma } from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import { adUuid } from './ad-artwork.js';
import { campaignSummary } from './ad-campaign.js';
import {
  lockCampaignById,
  lockOwnedCampaign,
  type LockedCampaignRow,
} from './ad-campaign-reservation.js';
import { publishAdvertiserChanges } from './ad-replica.js';
import { recordSyncOutbox } from './sync-outbox.js';

export type AdCampaignDeliveryState = 'active' | 'paused' | 'rejected';

export const MAX_REJECTED_REASON_LENGTH = 300;

export type CampaignTransitionFailureReason =
  'not_found' | 'conflict' | 'funded_delete_blocked' | 'invalid_reason';

export type CampaignTransitionResult =
  | { ok: true; campaign: ReturnType<typeof campaignSummary> }
  | { ok: false; reason: CampaignTransitionFailureReason };

type TransitionPlan =
  | { ok: true; data: Prisma.AdCampaignUpdateInput }
  | { ok: false; reason: CampaignTransitionFailureReason };

// Normalizes an optional admin rejection reason; non-strings or >300 chars
// return undefined so callers can respond with 400 Bad Request.
export function normalizeRejectedReason(
  input: unknown,
): string | null | undefined {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string') return undefined;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_REJECTED_REASON_LENGTH) return undefined;
  return trimmed;
}

// Serializes a delivery-state transition inside a row-locked transaction,
// records an advertiser outbox entry, and publishes replica sync after commit.
async function runLockedTransition(
  campaignId: string,
  lockRow: (
    tx: Prisma.TransactionClient,
  ) => Promise<LockedCampaignRow | undefined>,
  planTransition: (
    tx: Prisma.TransactionClient,
    locked: LockedCampaignRow,
  ) => Promise<TransitionPlan> | TransitionPlan,
): Promise<CampaignTransitionResult> {
  if (!adUuid.test(campaignId)) {
    return { ok: false, reason: 'not_found' };
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const locked = await lockRow(tx);
    if (!locked || locked.deletedAt) {
      return { ok: false as const, reason: 'not_found' as const };
    }

    const plan = await planTransition(tx, locked);
    if (!plan.ok) {
      return plan;
    }

    const updated = await tx.adCampaign.update({
      where: { id: campaignId },
      data: plan.data,
      include: { paymentOrder: { select: { providerOrderId: true } } },
    });
    await recordSyncOutbox(tx, 'ADVERTISER', locked.authUserId);
    return {
      ok: true as const,
      authUserId: locked.authUserId,
      campaign: campaignSummary(updated),
    };
  });

  if (!outcome.ok) {
    return outcome;
  }

  await publishAdvertiserChanges(outcome.authUserId);
  return { ok: true, campaign: outcome.campaign };
}

function runOwnerTransition(
  authUserId: string,
  campaignId: string,
  planTransition: (
    tx: Prisma.TransactionClient,
    locked: LockedCampaignRow,
  ) => Promise<TransitionPlan> | TransitionPlan,
): Promise<CampaignTransitionResult> {
  return runLockedTransition(
    campaignId,
    (tx) => lockOwnedCampaign(tx, authUserId, campaignId),
    planTransition,
  );
}

// Pauses an active campaign owned by authUserId; rejects paused/rejected rows.
export function pauseOwnedCampaign(
  authUserId: string,
  campaignId: string,
): Promise<CampaignTransitionResult> {
  return runOwnerTransition(authUserId, campaignId, (_tx, locked) => {
    if (locked.deliveryState !== 'active') {
      return { ok: false, reason: 'conflict' };
    }
    return {
      ok: true,
      data: {
        deliveryState: 'paused',
        pausedAt: new Date(),
      },
    };
  });
}

// Resumes a paused campaign owned by authUserId; refuses active/rejected rows.
export function resumeOwnedCampaign(
  authUserId: string,
  campaignId: string,
): Promise<CampaignTransitionResult> {
  return runOwnerTransition(authUserId, campaignId, (_tx, locked) => {
    if (locked.deliveryState !== 'paused') {
      return { ok: false, reason: 'conflict' };
    }
    return {
      ok: true,
      data: {
        deliveryState: 'active',
        pausedAt: null,
      },
    };
  });
}

// Soft-deletes an unpaid or fully-spent campaign inside the row lock,
// blocking deletion if any unspent balance or payment reservation exists.
export function deleteOwnedCampaign(
  authUserId: string,
  campaignId: string,
): Promise<CampaignTransitionResult> {
  return runOwnerTransition(authUserId, campaignId, async (tx, locked) => {
    if (
      locked.fundedPaise > locked.spentPaise ||
      locked.razorpayOrderId !== null
    ) {
      return { ok: false, reason: 'funded_delete_blocked' };
    }

    // Required even when razorpayOrderId is null: reserveCampaignOrder creates
    // AdCampaignPaymentOrder rows without populating legacy AdCampaign.razorpayOrderId.
    const paymentOrder = await tx.adCampaignPaymentOrder.findUnique({
      where: { campaignId },
      select: { id: true },
    });
    if (paymentOrder) {
      return { ok: false, reason: 'funded_delete_blocked' };
    }

    const now = new Date();
    return {
      ok: true,
      data: {
        deletedAt: now,
        deliveryState: 'paused',
        pausedAt: locked.pausedAt ?? now,
        unspentOnDeletePaise: locked.fundedPaise > 0n ? 0n : null,
      },
    };
  });
}

// Admin moderation: marks a non-deleted, non-rejected campaign as rejected.
export async function rejectCampaign(
  campaignId: string,
  reasonInput?: unknown,
): Promise<CampaignTransitionResult> {
  const normalizedReason = normalizeRejectedReason(reasonInput);
  if (normalizedReason === undefined) {
    return { ok: false, reason: 'invalid_reason' };
  }

  return runLockedTransition(
    campaignId,
    (tx) => lockCampaignById(tx, campaignId),
    (_tx, locked) => {
      if (locked.deliveryState === 'rejected') {
        return { ok: false, reason: 'conflict' };
      }
      return {
        ok: true,
        data: {
          deliveryState: 'rejected',
          rejectedAt: new Date(),
          rejectedReason: normalizedReason,
          pausedAt: null,
        },
      };
    },
  );
}

// Admin moderation: restores a rejected campaign to paused state so the owner
// can review and resume it explicitly.
export function restoreCampaign(
  campaignId: string,
): Promise<CampaignTransitionResult> {
  return runLockedTransition(
    campaignId,
    (tx) => lockCampaignById(tx, campaignId),
    (_tx, locked) => {
      if (locked.deliveryState !== 'rejected') {
        return { ok: false, reason: 'conflict' };
      }
      return {
        ok: true,
        data: {
          deliveryState: 'paused',
          pausedAt: new Date(),
          rejectedAt: null,
          rejectedReason: null,
        },
      };
    },
  );
}

import { randomUUID } from 'node:crypto';
import { prisma } from '../db.js';
import { hasWalletHistory } from './ads/campaign-funds.js';
import {
  Prisma,
  type AdCampaignPaymentMode,
} from '../../generated/prisma/index.js';

export type LockedCampaignRow = {
  authUserId: string;
  budgetPaise: bigint;
  fundedPaise: bigint;
  spentPaise: bigint;
  razorpayOrderId: string | null;
  deliveryState: string;
  pausedAt: Date | null;
  deletedAt: Date | null;
  // An image ad whose stored image the daily cleanup removed.
  imageRemoved: boolean;
};

const lockedColumns = Prisma.sql`
  "authUserId", "budgetPaise", "fundedPaise", "spentPaise", "razorpayOrderId", "deliveryState", "pausedAt", "deletedAt",
  ("artworkRemovedAt" IS NOT NULL AND COALESCE("creative"->>'hasArtwork' = 'true', false)) AS "imageRemoved"`;

export async function lockOwnedCampaign(
  transaction: Prisma.TransactionClient,
  authUserId: string,
  campaignId: string,
) {
  // Budget edits, checkout reservations, and delivery state transitions share
  // this single FOR UPDATE row lock so concurrent updates serialize safely.
  const [campaign] = await transaction.$queryRaw<LockedCampaignRow[]>`
    SELECT ${lockedColumns}
    FROM "AdCampaign"
    WHERE "id" = ${campaignId}::uuid AND "authUserId" = ${authUserId}
    FOR UPDATE
  `;
  return campaign;
}

export async function lockCampaignById(
  transaction: Prisma.TransactionClient,
  campaignId: string,
) {
  // Admin moderation transitions lock by campaign ID across owners.
  const [campaign] = await transaction.$queryRaw<LockedCampaignRow[]>`
    SELECT ${lockedColumns}
    FROM "AdCampaign"
    WHERE "id" = ${campaignId}::uuid
    FOR UPDATE
  `;
  return campaign;
}

export async function reserveCampaignOrder(
  authUserId: string,
  campaignId: string,
  retryAttempt?: number,
  mode: AdCampaignPaymentMode = 'TEST',
) {
  return prisma.$transaction(async (transaction) => {
    const campaign = await lockOwnedCampaign(
      transaction,
      authUserId,
      campaignId,
    );
    if (
      !campaign ||
      campaign.deletedAt ||
      campaign.razorpayOrderId ||
      campaign.fundedPaise > 0n ||
      (await hasWalletHistory(transaction, authUserId, campaignId))
    )
      return null;

    const savedOrder = await transaction.adCampaignPaymentOrder.findUnique({
      where: { campaignId },
    });
    if (savedOrder) {
      if (savedOrder.mode !== mode) return null;
      if (
        savedOrder.providerOrderId === null &&
        savedOrder.creationRejected &&
        savedOrder.creationAttempt === retryAttempt
      ) {
        const order = await transaction.adCampaignPaymentOrder.update({
          where: { id: savedOrder.id },
          data: {
            creationRejected: false,
            creationAttempt: { increment: 1 },
          },
        });
        return { order, created: true };
      }
      return { order: savedOrder, created: false };
    }
    if (retryAttempt !== undefined) return null;

    // The saved UUID doubles as the stable merchant receipt for recovery.
    const id = randomUUID();
    const order = await transaction.adCampaignPaymentOrder.create({
      data: {
        id,
        campaignId,
        mode,
        receipt: id,
        amountPaise: campaign.budgetPaise,
      },
    });
    return { order, created: true };
  });
}

import { randomUUID } from 'node:crypto';
import { prisma } from '../db.js';
import type {
  AdCampaignPaymentMode,
  Prisma,
} from '../../generated/prisma/index.js';

export async function lockOwnedCampaign(
  transaction: Prisma.TransactionClient,
  authUserId: string,
  campaignId: string,
) {
  // Budget edits and reservations take the same row lock before checking the order.
  const [campaign] = await transaction.$queryRaw<
    {
      budgetPaise: bigint;
      fundedPaise: bigint;
      razorpayOrderId: string | null;
    }[]
  >`
    SELECT "budgetPaise", "fundedPaise", "razorpayOrderId"
    FROM "AdCampaign"
    WHERE "id" = ${campaignId}::uuid AND "authUserId" = ${authUserId}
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
    if (!campaign || campaign.razorpayOrderId || campaign.fundedPaise > 0n)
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

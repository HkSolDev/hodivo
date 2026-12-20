import { MIN_CAMPAIGN_BUDGET_PAISE } from '../../lib/advertise/campaign-budget.js';
import { prisma } from '../db.js';
import { publishAdvertiserChanges } from './ad-replica.js';
import { recordSyncOutbox } from './sync-outbox.js';
import { campaignSummary } from './ad-campaign.js';
import { reserveCampaignOrder } from './ad-campaign-reservation.js';
import {
  RazorpayRequestError,
  type razorpayTestClient,
} from './razorpay-test.js';

type Gateway = NonNullable<ReturnType<typeof razorpayTestClient>>;

export async function campaignCheckoutStatus(
  authUserId: string,
  id: string,
  gateway: Gateway,
) {
  // This read-only path can neither reserve an order nor fund a campaign.
  const order = await prisma.adCampaignPaymentOrder.findFirst({
    where: { campaignId: id, campaign: { authUserId, fundedPaise: 0n } },
  });
  if (!order?.providerOrderId) return null;

  const amount = Number(order.amountPaise);
  if (
    !Number.isSafeInteger(amount) ||
    amount < MIN_CAMPAIGN_BUDGET_PAISE ||
    order.currency !== 'INR'
  )
    return { state: 'pending' as const, order: null };

  const allowed = await gateway
    .canOpenCheckout(order.providerOrderId, order.receipt, amount)
    .catch(() => false);
  return allowed
    ? {
        state: 'ready' as const,
        order: {
          id: order.providerOrderId,
          key: gateway.key,
          amount,
          currency: 'INR' as const,
        },
      }
    : { state: 'pending' as const, order: null };
}

export async function campaignPayment(
  authUserId: string,
  id: string,
  action: 'checkout' | 'confirm',
  gateway: Gateway,
  retryAttempt?: number,
) {
  const where = { id, authUserId };
  let campaign = await prisma.adCampaign.findFirst({ where });
  if (!campaign) return null;

  if (action === 'checkout') {
    if (campaign.fundedPaise > 0n)
      return {
        campaign: campaignSummary(campaign),
        order: null,
        preparation: null,
        retryAttempt: null,
      };

    const order = campaign.razorpayOrderId
      ? null
      : await prepareCampaignOrder(authUserId, id, gateway, retryAttempt);
    if (!order && retryAttempt !== undefined && !campaign.razorpayOrderId)
      return null;
    const providerOrderId = campaign.razorpayOrderId ?? order?.providerOrderId;
    const rejectedAttempt = order?.creationRejected
      ? order.creationAttempt
      : null;
    return {
      campaign: campaignSummary(campaign),
      order: providerOrderId ? { id: providerOrderId, key: gateway.key } : null,
      preparation: providerOrderId
        ? ('ready' as const)
        : rejectedAttempt === null
          ? ('preparing' as const)
          : ('rejected' as const),
      retryAttempt: rejectedAttempt,
    };
  }

  const orderId = campaign.razorpayOrderId;
  if (orderId && !campaign.razorpayPaymentId) {
    const paymentId = await gateway.capturedPayment(
      orderId,
      Number(campaign.budgetPaise),
    );
    if (paymentId) {
      const fundedPaise = campaign.budgetPaise;
      const changed = await prisma.$transaction(async (tx) => {
        const result = await tx.adCampaign.updateMany({
          where: {
            ...where,
            razorpayOrderId: orderId,
            razorpayPaymentId: null,
          },
          data: { razorpayPaymentId: paymentId, fundedPaise },
        });
        if (result.count) await recordSyncOutbox(tx, 'ADVERTISER', authUserId);
        return result.count;
      });
      if (changed) await publishAdvertiserChanges(authUserId);
      campaign = await prisma.adCampaign.findFirst({ where });
      if (!campaign) return null;
    }
  }

  return {
    campaign: campaignSummary(campaign),
    order: null,
    preparation: null,
    retryAttempt: null,
  };
}

async function prepareCampaignOrder(
  authUserId: string,
  campaignId: string,
  gateway: Gateway,
  retryAttempt?: number,
) {
  const reservation = await reserveCampaignOrder(
    authUserId,
    campaignId,
    retryAttempt,
  );
  if (!reservation) return null;

  const { order, created } = reservation;
  if (order.providerOrderId || order.creationRejected) return order;

  const amount = Number(order.amountPaise);
  if (
    !Number.isSafeInteger(amount) ||
    amount < MIN_CAMPAIGN_BUDGET_PAISE ||
    order.currency !== 'INR'
  )
    throw new Error('Invalid reserved payment amount');

  const pendingAttempt = {
    id: order.id,
    providerOrderId: null,
    creationAttempt: order.creationAttempt,
    creationRejected: false,
  };
  try {
    // Only the request holding the creation claim can send a POST.
    const providerOrder = created
      ? await gateway.createOrder(order.receipt, amount)
      : await gateway.findOrder(order.receipt, amount);
    if (providerOrder) {
      await prisma.adCampaignPaymentOrder.updateMany({
        where: pendingAttempt,
        data: {
          providerOrderId: providerOrder.id,
          providerStatus: providerOrder.status,
        },
      });
    }
  } catch (error) {
    if (!(error instanceof RazorpayRequestError)) throw error;
    // Razorpay documents a create 401 as rejection before authentication.
    if (created && error.status === 401)
      await prisma.adCampaignPaymentOrder.updateMany({
        where: pendingAttempt,
        data: { creationRejected: true },
      });
  }

  return prisma.adCampaignPaymentOrder.findUnique({
    where: { id: order.id },
  });
}

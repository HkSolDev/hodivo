import type { AdCampaignPaymentOrder } from '../../generated/prisma/index.js';
import { MIN_CAMPAIGN_BUDGET_PAISE } from '../../lib/advertise/campaign-budget.js';
import { prisma } from '../db.js';
import { publishAdvertiserChanges } from './ad-replica.js';
import { campaignSummary } from './ad-campaign.js';
import {
  lockOwnedCampaign,
  reserveCampaignOrder,
} from './ad-campaign-reservation.js';
import {
  RazorpayRequestError,
  type parseRazorpayCallback,
  type razorpayTestClient,
} from './razorpay-test.js';
import { recordSyncOutbox } from './sync-outbox.js';

type Gateway = NonNullable<ReturnType<typeof razorpayTestClient>>;

export async function campaignCheckoutStatus(
  authUserId: string,
  id: string,
  gateway: Gateway,
) {
  // This read-only path can neither reserve an order nor fund a campaign.
  const order = await prisma.adCampaignPaymentOrder.findFirst({
    where: {
      campaignId: id,
      mode: gateway.mode,
      campaign: { authUserId, fundedPaise: 0n },
    },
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

export async function confirmCampaignPayment(
  authUserId: string,
  id: string,
  gateway: Gateway,
  callback?: NonNullable<ReturnType<typeof parseRazorpayCallback>>,
) {
  const order = await prisma.adCampaignPaymentOrder.findFirst({
    where: { campaignId: id, mode: gateway.mode, campaign: { authUserId } },
  });
  if (!order?.providerOrderId) return null;

  const amount = reservedAmount(order);
  const verified = callback
    ? await gateway.verifyPayment(order.providerOrderId, amount, callback)
    : undefined;
  if (callback && !verified) return { state: 'invalid' as const };
  const payments = verified
    ? [verified]
    : await gateway.recoverPayments(order.providerOrderId, amount);
  return recordCampaignPayments(authUserId, order, payments);
}

export async function confirmCampaignWebhook(
  orderId: string,
  paymentId: string,
  gateway: Gateway,
) {
  const order = await prisma.adCampaignPaymentOrder.findUnique({
    where: { providerOrderId: orderId },
    include: { campaign: { select: { authUserId: true } } },
  });
  if (!order || order.mode !== gateway.mode) return;
  // A delayed event can predate a refund, so fetch the current payment before funding.
  const payment = await gateway.fetchWebhookPayment(
    orderId,
    reservedAmount(order),
    paymentId,
  );
  if (payment?.status === 'captured')
    await recordCampaignPayments(order.campaign.authUserId, order, [payment]);
}

function reservedAmount(order: AdCampaignPaymentOrder) {
  const amount = Number(order.amountPaise);
  if (
    !Number.isSafeInteger(amount) ||
    amount < MIN_CAMPAIGN_BUDGET_PAISE ||
    order.currency !== 'INR'
  )
    throw new Error('Invalid reserved payment amount');

  return amount;
}

async function recordCampaignPayments(
  authUserId: string,
  order: AdCampaignPaymentOrder,
  payments: Awaited<ReturnType<Gateway['recoverPayments']>>,
) {
  const id = order.campaignId;
  const statuses = await prisma.$transaction(async (tx) => {
    // Serialize Checkout, recovery, and webhook funding for this campaign.
    const campaign = await lockOwnedCampaign(tx, authUserId, id);
    if (!campaign) return null;
    // Sort provider IDs so concurrent recovery requests take row locks in the same order.
    payments.sort((a, b) => a.id.localeCompare(b.id));
    for (const payment of payments) {
      const where = { orderId: order.id, providerPaymentId: payment.id };
      await tx.adCampaignPaymentAttempt.createMany({
        data: {
          ...where,
          providerStatus: payment.status,
          amountPaise: order.amountPaise,
        },
        skipDuplicates: true,
      });
      const predecessor = {
        created: [],
        authorized: ['created'],
        failed: ['created', 'authorized'],
        captured: ['created', 'authorized', 'failed'],
        refunded: ['created', 'authorized', 'captured'],
      } as const;
      await tx.adCampaignPaymentAttempt.updateMany({
        where: {
          ...where,
          providerStatus: { in: [...predecessor[payment.status]] },
        },
        data: { providerStatus: payment.status },
      });
    }
    const recorded = await tx.adCampaignPaymentAttempt.findMany({
      where: {
        orderId: order.id,
        providerPaymentId: { in: payments.map((payment) => payment.id) },
      },
      select: { providerPaymentId: true, providerStatus: true },
    });
    // A historical capture cannot verify the current provider snapshot.
    const storedStatuses = new Map(
      recorded.map(({ providerPaymentId, providerStatus }) => [
        providerPaymentId,
        providerStatus,
      ]),
    );
    const current = payments.filter(
      (payment) =>
        storedStatuses.has(payment.id) &&
        (payment.status !== 'captured' ||
          storedStatuses.get(payment.id) === 'captured'),
    );
    const capture = current.find(({ status }) => status === 'captured');
    if (capture && campaign.fundedPaise === 0n) {
      const accepted = await tx.adCampaignPaymentOrder.updateMany({
        where: {
          id: order.id,
          providerOrderId: order.providerOrderId,
          amountPaise: order.amountPaise,
          currency: order.currency,
          mode: order.mode,
          acceptedPaymentId: null,
        },
        data: { acceptedPaymentId: capture.id },
      });
      if (accepted.count === 1) {
        // Commit credit with the outbox so a replay can recover when either write fails.
        await tx.adCampaign.update({
          where: { id },
          data: { fundedPaise: order.amountPaise },
        });
        await recordSyncOutbox(tx, 'ADVERTISER', authUserId);
      }
    }
    return current.map(({ status }) => status);
  });
  if (!statuses) return null;
  if (statuses.includes('captured')) await publishAdvertiserChanges(authUserId);
  return {
    state: statuses.includes('captured')
      ? ('captured' as const)
      : statuses.includes('authorized') || statuses.includes('created')
        ? ('pending' as const)
        : statuses.includes('failed')
          ? ('failed' as const)
          : ('awaiting' as const),
  };
}

export async function campaignPayment(
  authUserId: string,
  id: string,
  _action: 'checkout',
  gateway: Gateway,
  retryAttempt?: number,
) {
  const campaign = await prisma.adCampaign.findFirst({
    where: { id, authUserId },
  });
  if (!campaign) return null;
  if (campaign.fundedPaise > 0n)
    return {
      campaign: campaignSummary(campaign),
      order: null,
      preparation: null,
      retryAttempt: null,
    };

  const order = campaign.razorpayOrderId
    ? await prisma.adCampaignPaymentOrder.findUnique({
        where: { campaignId: id },
      })
    : await prepareCampaignOrder(authUserId, id, gateway, retryAttempt);
  if (
    !order ||
    order.mode !== gateway.mode ||
    (campaign.razorpayOrderId &&
      order.providerOrderId !== campaign.razorpayOrderId)
  )
    return null;
  const providerOrderId = order.providerOrderId;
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
    gateway.mode,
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

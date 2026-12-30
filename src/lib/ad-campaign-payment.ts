import type { AdCampaignPaymentOrder } from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import { publishAdvertiserChanges } from './ad-replica.js';
import { campaignSummary } from './ad-campaign.js';
import {
  lockOwnedCampaign,
  reserveCampaignOrder,
} from './ad-campaign-reservation.js';
import type { parseRazorpayCallback } from './razorpay-test.js';
import { recordSyncOutbox } from './sync-outbox.js';
import {
  hasWalletHistory,
  isAdWalletEnabled,
  isSpendableMode,
} from './ads/campaign-funds.js';
import {
  openCheckout,
  paymentState,
  recordPaymentAttempts,
  reservedAmount,
  resolveProviderOrder,
  verifiedPayments,
  type Gateway,
} from './ads/payment-order.js';
import { sendPaymentEmail } from './ads/payment-email.js';
import { creditPayment, recordTopupPayments } from './ads/wallet-topup.js';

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
      campaign: { authUserId, fundedPaise: 0n, deletedAt: null },
    },
  });
  if (
    !order?.providerOrderId ||
    (await hasWalletHistory(prisma, authUserId, id))
  )
    return null;

  const checkout = await openCheckout(order, gateway);
  return checkout
    ? { state: 'ready' as const, order: checkout }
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

  const payments = await verifiedPayments(
    order,
    order.providerOrderId,
    gateway,
    callback,
  );
  if (!payments) return { state: 'invalid' as const };
  return recordCampaignPayments(authUserId, id, order, payments);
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
  if (payment?.status !== 'captured') return;
  // Not behind the wallet switch: money already paid must still be credited.
  if (order.purpose === 'TOPUP') await recordTopupPayments(order, [payment]);
  else if (order.campaignId && order.campaign)
    await recordCampaignPayments(
      order.campaign.authUserId,
      order.campaignId,
      order,
      [payment],
    );
}

// Records verified Razorpay payment attempts, credits campaign funding once on
// capture, and returns the updated primary campaign summary when captured.
async function recordCampaignPayments(
  authUserId: string,
  id: string,
  order: AdCampaignPaymentOrder,
  payments: Awaited<ReturnType<Gateway['recoverPayments']>>,
) {
  // Set by the one call that records the money, so it is emailed once.
  let receipt: Parameters<typeof sendPaymentEmail>[0] | undefined;
  let fundedAd = false;
  const result = await prisma.$transaction(async (tx) => {
    // Serialize Checkout, recovery, and webhook funding for this campaign.
    const campaign = await lockOwnedCampaign(tx, authUserId, id);
    if (!campaign) return null;
    const current = await recordPaymentAttempts(tx, order, payments);
    const capture = current.find(({ status }) => status === 'captured');
    // The ad may have been funded from the wallet, paused or deleted while
    // Checkout was open. The payment then belongs to the wallet, not nowhere.
    // Only the pause rule follows the switch: the rest must hold in a rollback,
    // when the wallet can no longer be used but late payments still arrive.
    const canFund =
      campaign.deletedAt === null &&
      campaign.fundedPaise === 0n &&
      order.amountPaise <= campaign.budgetPaise;
    const toWallet =
      isSpendableMode(order.mode) &&
      (!canFund ||
        (isAdWalletEnabled() && campaign.deliveryState === 'paused'));
    if (capture && (toWallet || canFund)) {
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
      const paid = {
        authUserId,
        paymentId: capture.id,
        amountPaise: order.amountPaise,
      };
      if (accepted.count === 1 && toWallet) {
        if (await creditPayment(tx, authUserId, capture.id, order))
          receipt = paid;
      } else if (accepted.count === 1) {
        // Commit credit with the outbox so a replay can recover when either write fails.
        await tx.adCampaign.update({
          where: { id },
          data: { fundedPaise: order.amountPaise },
        });
        await recordSyncOutbox(tx, 'ADVERTISER', authUserId);
        receipt = paid;
        fundedAd = true;
      }
    }
    const statuses = current.map(({ status }) => status);
    const latestCampaign = statuses.includes('captured')
      ? await tx.adCampaign.findUnique({
          where: { id },
          include: { paymentOrder: { select: { providerOrderId: true } } },
        })
      : null;
    return { statuses, latestCampaign };
  });
  if (!result) return null;
  if (receipt) {
    const ad =
      fundedAd && result.latestCampaign
        ? campaignSummary(result.latestCampaign)
        : null;
    void sendPaymentEmail({
      ...receipt,
      ad: ad
        ? {
            id,
            headline: ad.headline,
            deliveryState: ad.deliveryState,
          }
        : undefined,
    });
  }
  const { statuses, latestCampaign } = result;
  if (statuses.includes('captured')) await publishAdvertiserChanges(authUserId);
  const state = paymentState(statuses);
  const confirmedCampaign =
    state === 'captured' && latestCampaign && latestCampaign.fundedPaise > 0n
      ? campaignSummary(latestCampaign)
      : undefined;
  return confirmedCampaign ? { state, campaign: confirmedCampaign } : { state };
}

// Prepares or reads the Razorpay order reservation for a campaign and returns the
// current campaign summary alongside checkout readiness.
export async function campaignPayment(
  authUserId: string,
  id: string,
  _action: 'checkout',
  gateway: Gateway,
  retryAttempt?: number,
) {
  const campaign = await prisma.adCampaign.findFirst({
    where: { id, authUserId },
    include: { paymentOrder: { select: { providerOrderId: true } } },
  });
  if (!campaign) return null;
  // A released ad holds nothing, but its budget comes from the wallet on resume.
  if (
    campaign.fundedPaise > 0n ||
    (await hasWalletHistory(prisma, authUserId, id))
  )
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
    campaign: campaignSummary({ ...campaign, paymentOrder: order }),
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

  return resolveProviderOrder(authUserId, reservation, gateway);
}

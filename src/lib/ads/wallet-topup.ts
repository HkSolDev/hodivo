import type {
  AdCampaignPaymentOrder,
  Prisma,
} from '../../../generated/prisma/index.js';
import { prisma } from '../../db.js';
import type { parseRazorpayCallback } from '../razorpay-test.js';
import {
  openCheckout,
  paymentState,
  recordPaymentAttempts,
  resolveProviderOrder,
  verifiedPayments,
  type Gateway,
} from './payment-order.js';
import { isSpendableMode } from './campaign-funds.js';
import { sendPaymentEmail } from './payment-email.js';
import { postWalletEntry } from './wallet-ledger.js';
import type { MoneyRequest } from './wallet-request.js';

const WALLET_HISTORY_LIMIT = 50;

// Creates the Razorpay order for a top-up, or returns the one this request
// already made. Returns null when the request ID was used for something else.
export async function prepareTopup(
  authUserId: string,
  input: MoneyRequest,
  gateway: Gateway,
) {
  const { paise: amountPaise, requestId: id } = input;
  const { count } = await prisma.adCampaignPaymentOrder.createMany({
    data: {
      id,
      receipt: id,
      purpose: 'TOPUP',
      authUserId,
      mode: gateway.mode,
      amountPaise,
    },
    skipDuplicates: true,
  });
  const reserved = await prisma.adCampaignPaymentOrder.findUnique({
    where: { id },
  });
  if (
    !reserved ||
    reserved.purpose !== 'TOPUP' ||
    reserved.authUserId !== authUserId ||
    reserved.mode !== gateway.mode ||
    reserved.amountPaise !== amountPaise
  )
    return null;

  const order = await resolveProviderOrder(
    authUserId,
    { order: reserved, created: count === 1 },
    gateway,
  );
  const paid = await prisma.adCampaignPaymentAttempt.findFirst({
    where: {
      orderId: id,
      providerStatus: { in: ['captured', 'refunded'] },
    },
    select: { id: true },
  });
  const checkout = !paid && order ? await openCheckout(order, gateway) : null;
  return {
    id,
    preparation: paid
      ? ('paid' as const)
      : checkout
        ? ('ready' as const)
        : order?.creationRejected
          ? ('rejected' as const)
          : order?.providerOrderId
            ? ('pending' as const)
            : ('preparing' as const),
    order: checkout,
  };
}

export async function confirmTopup(
  authUserId: string,
  id: string,
  gateway: Gateway,
  callback?: NonNullable<ReturnType<typeof parseRazorpayCallback>>,
) {
  const order = await prisma.adCampaignPaymentOrder.findFirst({
    where: { id, purpose: 'TOPUP', authUserId, mode: gateway.mode },
  });
  if (!order?.providerOrderId) return null;
  const payments = await verifiedPayments(
    order,
    order.providerOrderId,
    gateway,
    callback,
  );
  if (!payments) return { state: 'invalid' as const };
  return { state: await recordTopupPayments(order, payments) };
}

// Confirm, recovery and the webhook all end here and may run at the same time.
export async function recordTopupPayments(
  order: AdCampaignPaymentOrder,
  payments: Parameters<typeof recordPaymentAttempts>[2],
) {
  const { authUserId } = order;
  if (!authUserId) throw new Error('Top-up order has no owner');
  const credited: string[] = [];
  const current = await prisma.$transaction(async (tx) => {
    const recorded = await recordPaymentAttempts(tx, order, payments);
    // Razorpay captures one payment per order. If it ever captures two, the
    // advertiser paid twice and must be credited twice.
    for (const payment of recorded)
      if (
        payment.status === 'captured' &&
        (await creditPayment(tx, authUserId, payment.id, order))
      )
        credited.push(payment.id);
    return recorded;
  });
  for (const paymentId of credited)
    void sendPaymentEmail({
      authUserId,
      paymentId,
      amountPaise: order.amountPaise,
    });
  return paymentState(current.map(({ status }) => status));
}

// The key is the provider's payment ID, so one payment is credited once however
// often and from wherever it is reported. True only for the call that credits it.
export async function creditPayment(
  tx: Prisma.TransactionClient,
  authUserId: string,
  paymentId: string,
  { mode, amountPaise }: Pick<AdCampaignPaymentOrder, 'mode' | 'amountPaise'>,
) {
  if (!isSpendableMode(mode))
    throw new Error('A test payment cannot become live balance');
  const { outcome } = await postWalletEntry(tx, {
    authUserId,
    kind: 'TOPUP',
    amountPaise,
    idempotencyKey: `payment:${paymentId}`,
  });
  if (outcome !== 'posted' && outcome !== 'duplicate')
    throw new Error(`Unexpected wallet outcome: ${outcome}`);
  return outcome === 'posted';
}

// Read from primary: the wallet has no replica copy, and a stale balance misleads.
export async function getAdWallet(authUserId: string) {
  const wallet = await prisma.adWallet.findUnique({
    where: { authUserId },
    include: {
      entries: {
        orderBy: { createdAt: 'desc' },
        take: WALLET_HISTORY_LIMIT,
      },
    },
  });
  return {
    balancePaise: Number(wallet?.balancePaise ?? 0n),
    entries: (wallet?.entries ?? []).map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      amountPaise: Number(entry.amountPaise),
      balanceAfterPaise: Number(entry.balanceAfterPaise),
      campaignId: entry.campaignId,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

import type {
  AdCampaignPaymentOrder,
  Prisma,
} from '../../../generated/prisma/index.js';
import { MIN_CAMPAIGN_BUDGET_PAISE } from '../../../lib/advertise/campaign-budget.js';
import { prisma } from '../../db.js';
import { isLocalAdvertiserEnabled } from '../ad-artwork.js';
import { publishAdvertiserChanges } from '../ad-replica.js';
import {
  RazorpayRequestError,
  razorpayTestClient,
  type parseRazorpayCallback,
  type razorpayLivePilot,
} from '../razorpay-test.js';
import { recordSyncOutbox } from '../sync-outbox.js';

// Shared by campaign orders and wallet top-ups: one order, any number of
// payment attempts, and the rules for what each provider answer means.

export type Gateway = NonNullable<ReturnType<typeof razorpayTestClient>>;
type Payments = Awaited<ReturnType<Gateway['recoverPayments']>>;

// Confirming stays possible while new live checkouts are switched off, so money
// already paid is never stranded.
export function paymentGateway(
  livePilot: ReturnType<typeof razorpayLivePilot>,
  confirming: boolean,
): Gateway | null {
  if (isLocalAdvertiserEnabled()) return razorpayTestClient();
  return livePilot && (confirming || livePilot.checkoutEnabled)
    ? livePilot.gateway
    : null;
}

export function reservedAmount(order: AdCampaignPaymentOrder) {
  const amount = Number(order.amountPaise);
  if (
    !Number.isSafeInteger(amount) ||
    amount < MIN_CAMPAIGN_BUDGET_PAISE ||
    order.currency !== 'INR'
  )
    throw new Error('Invalid reserved payment amount');

  return amount;
}

// Returns the details to open Checkout only while Razorpay confirms the order is
// unpaid and has no payment in progress; null means wait or check the payment.
export async function openCheckout(
  order: AdCampaignPaymentOrder,
  gateway: Gateway,
) {
  if (!order.providerOrderId) return null;
  try {
    const { providerOrderId: id, receipt } = order;
    const amount = reservedAmount(order);
    return (await gateway.canOpenCheckout(id, receipt, amount))
      ? { id, key: gateway.key, amount, currency: 'INR' as const }
      : null;
  } catch {
    return null;
  }
}

// Checks a signed Checkout callback, or asks Razorpay for the order's payments
// when there is none. Returns null when the callback cannot be trusted.
export async function verifiedPayments(
  order: AdCampaignPaymentOrder,
  providerOrderId: string,
  gateway: Gateway,
  callback?: NonNullable<ReturnType<typeof parseRazorpayCallback>>,
): Promise<Payments | null> {
  const amount = reservedAmount(order);
  if (!callback) return gateway.recoverPayments(providerOrderId, amount);
  const verified = await gateway.verifyPayment(
    providerOrderId,
    amount,
    callback,
  );
  return verified && [verified];
}

// Stores each attempt's latest status and returns the payments that are current.
export async function recordPaymentAttempts(
  tx: Prisma.TransactionClient,
  order: AdCampaignPaymentOrder,
  payments: Payments,
): Promise<Payments> {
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
  return payments.filter(
    (payment) =>
      storedStatuses.has(payment.id) &&
      (payment.status !== 'captured' ||
        storedStatuses.get(payment.id) === 'captured'),
  );
}

export function paymentState(statuses: Payments[number]['status'][]) {
  return statuses.includes('captured')
    ? ('captured' as const)
    : statuses.includes('authorized') || statuses.includes('created')
      ? ('pending' as const)
      : statuses.includes('failed')
        ? ('failed' as const)
        : ('awaiting' as const);
}

// Returns true only for client/auth/validation rejections (400/401/403/404/422) where
// Razorpay could not have created an order. Timeouts, 408, 429, 5xx, and parse/network
// errors are treated as ambiguous so we reconcile by receipt instead of duplicating orders.
function isDefinitiveOrderRejection(status?: number): boolean {
  return (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    status === 422
  );
}

// Persists a resolved Razorpay providerOrderId with SyncOutbox in one transaction and
// notifies the read replica so "My ads" sees checkoutStarted immediately.
async function persistProviderOrder(
  authUserId: string,
  pendingAttempt: {
    id: string;
    providerOrderId: null;
    creationAttempt: number;
    creationRejected: false;
  },
  providerOrder: NonNullable<Awaited<ReturnType<Gateway['createOrder']>>>,
) {
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.adCampaignPaymentOrder.updateMany({
      where: pendingAttempt,
      data: {
        providerOrderId: providerOrder.id,
        providerStatus: providerOrder.status,
      },
    });
    if (result.count === 1) {
      await recordSyncOutbox(tx, 'ADVERTISER', authUserId);
    }
    return result.count === 1;
  });
  if (updated) await publishAdvertiserChanges(authUserId);
}

// Creates the Razorpay order for a saved reservation, or finds it by receipt, and
// handles definitive rejections and ambiguous failures without a second order.
export async function resolveProviderOrder(
  authUserId: string,
  reservation: { order: AdCampaignPaymentOrder; created: boolean },
  gateway: Gateway,
) {
  const { order, created } = reservation;
  if (order.providerOrderId || order.creationRejected) return order;

  const amount = reservedAmount(order);

  const pendingAttempt = {
    id: order.id,
    providerOrderId: null,
    creationAttempt: order.creationAttempt,
    creationRejected: false as const,
  };
  try {
    // Only the request holding the creation claim can send a POST.
    const providerOrder = created
      ? await gateway.createOrder(order.receipt, amount)
      : await gateway.findOrder(order.receipt, amount);
    if (providerOrder) {
      await persistProviderOrder(authUserId, pendingAttempt, providerOrder);
    }
  } catch (error) {
    if (!(error instanceof RazorpayRequestError)) throw error;
    if (created) {
      if (isDefinitiveOrderRejection(error.status)) {
        await prisma.adCampaignPaymentOrder.updateMany({
          where: pendingAttempt,
          data: { creationRejected: true },
        });
      } else {
        // Ambiguous failure: try immediate receipt lookup so an already-created order
        // recovers to 'ready' without issuing a second POST.
        try {
          const reconciled = await gateway.findOrder(order.receipt, amount);
          if (reconciled) {
            await persistProviderOrder(authUserId, pendingAttempt, reconciled);
          }
        } catch {
          // Leave creationRejected false ('preparing') so the next call reconciles again.
        }
      }
    }
  }

  return prisma.adCampaignPaymentOrder.findUnique({
    where: { id: order.id },
  });
}

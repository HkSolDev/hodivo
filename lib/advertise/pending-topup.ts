import type { CampaignConfirmation } from './ad-campaign-client';

export interface PendingTopup {
  requestId: string;
  orderId: string | null;
  amountPaise: number;
  startedAt: number;
  // The user closed Checkout without a payment being reported.
  dismissed: boolean;
}

// Longer than a UPI request stays open, after which a new payment is reasonable.
const START_OVER_AFTER_MS = 15 * 60_000;

const storageKey = (accountId: string) => `hodivo:pending-topup:${accountId}`;

// Kept in localStorage so a reload, another page or another tab cannot start a
// second payment. Blocked storage only loses that memory, never the payment.
export function readPendingTopup(accountId: string): PendingTopup | undefined {
  try {
    const topup = JSON.parse(
      localStorage.getItem(storageKey(accountId)) ?? 'null',
    );
    if (
      typeof topup?.requestId === 'string' &&
      Number.isSafeInteger(topup.amountPaise) &&
      Number.isSafeInteger(topup.startedAt)
    )
      return topup;
  } catch {
    // Unreadable data is treated as none.
  }
}

export function savePendingTopup(accountId: string, topup: PendingTopup) {
  try {
    localStorage.setItem(storageKey(accountId), JSON.stringify(topup));
  } catch {
    // See readPendingTopup.
  }
}

// Naming the request keeps a late answer from clearing a newer payment.
export function clearPendingTopup(accountId: string, requestId: string) {
  if (readPendingTopup(accountId)?.requestId !== requestId) return;
  try {
    localStorage.removeItem(storageKey(accountId));
  } catch {
    // See readPendingTopup.
  }
}

// "awaiting" means Razorpay lists no payment yet. That is final only when the
// user closed Checkout; otherwise the payment may still appear.
export function topupResult(
  state: CampaignConfirmation['state'],
  dismissed: boolean,
) {
  if (state === 'captured') return 'added';
  if (state === 'failed') return 'failed';
  return state === 'awaiting' && dismissed ? 'closed' : 'pending';
}

export function canStartOver(
  { startedAt }: Pick<PendingTopup, 'startedAt'>,
  now = Date.now(),
) {
  return Math.abs(now - startedAt) > START_OVER_AFTER_MS;
}

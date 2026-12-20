import { readAdDraftResponse } from './ad-draft-client';

export interface AdCampaignSummary {
  id: string;
  draftId: string;
  headline: string;
  budgetPaise: number;
  status: 'awaiting-payment' | 'funded';
  fundedPaise: number;
  spentPaise: number;
  qualifiedViews?: number;
  qualifiedClicks?: number;
  remainingPaise: number;
  checkoutStarted: boolean;
}

export async function saveAdCampaign(draftId: string, budgetPaise: number) {
  return readAdDraftResponse<AdCampaignSummary>(
    await fetch('/api/ad-campaigns', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ draftId, budgetPaise }),
    }),
  );
}

export async function listAdCampaigns(signal: AbortSignal) {
  return readAdDraftResponse<AdCampaignSummary[]>(
    await fetch('/api/ad-campaigns', { signal }),
  );
}

export interface CampaignPaymentResult {
  campaign: AdCampaignSummary;
  order: { id: string; key: string } | null;
  preparation: 'ready' | 'preparing' | 'rejected' | null;
  retryAttempt: number | null;
}

async function requestCampaignPayment(
  id: string,
  action: 'checkout',
  retryAttempt?: number,
) {
  return readAdDraftResponse<CampaignPaymentResult>(
    await fetch(`/api/ad-campaigns/${encodeURIComponent(id)}/${action}`, {
      method: 'POST',
      ...(retryAttempt === undefined
        ? {}
        : {
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ retryAttempt }),
          }),
    }),
  );
}

export async function prepareCampaignCheckout(
  id: string,
  retryAttempt?: number,
) {
  return requestCampaignPayment(id, 'checkout', retryAttempt);
}

export interface RazorpayCheckoutCallback {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface CampaignConfirmation {
  state: 'captured' | 'pending' | 'failed' | 'awaiting';
}

export async function checkCampaignPayment(
  id: string,
  callback?: RazorpayCheckoutCallback,
) {
  return readAdDraftResponse<CampaignConfirmation>(
    await fetch(`/api/ad-campaigns/${encodeURIComponent(id)}/confirm`, {
      method: 'POST',
      ...(callback
        ? {
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(callback),
          }
        : {}),
    }),
  );
}

export interface RazorpayCheckoutOrder {
  id: string;
  key: string;
  amount: number;
  currency: 'INR';
}

export type CampaignCheckoutStatus =
  | { state: 'ready'; order: RazorpayCheckoutOrder }
  | { state: 'pending'; order: null };

export async function checkCampaignCheckout(id: string) {
  return readAdDraftResponse<CampaignCheckoutStatus>(
    await fetch(`/api/ad-campaigns/${encodeURIComponent(id)}/checkout-status`, {
      method: 'POST',
    }),
  );
}

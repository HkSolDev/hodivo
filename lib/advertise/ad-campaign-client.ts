import { readAdDraftResponse } from './ad-draft-client';

export interface AdCampaignSummary {
  id: string;
  draftId: string;
  headline: string;
  budgetPaise: number;
  status: 'awaiting-payment' | 'funded';
  fundedPaise: number;
  spentPaise: number;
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
  action: 'checkout' | 'confirm',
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

export async function checkCampaignPayment(id: string) {
  return requestCampaignPayment(id, 'confirm');
}

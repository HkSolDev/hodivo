import { readAdDraftResponse } from './ad-draft-client';

export interface AdCampaignSummary {
  id: string;
  draftId: string;
  headline: string;
  budgetPaise: number;
  status: 'awaiting-payment';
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

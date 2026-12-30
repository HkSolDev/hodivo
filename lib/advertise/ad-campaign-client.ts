import type { AdSizeId } from './ad-sizes';
import { readAdDraftResponse } from './ad-draft-client';
import { readFundingResponse } from './ad-wallet-client';

export type AdCampaignDeliveryState = 'active' | 'paused' | 'rejected';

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
  deliveryState?: AdCampaignDeliveryState;
  pausedAt?: string | null;
  rejectedReason?: string | null;
  artworkRemovedAt?: string | null;
}

export interface AdCampaignDetail extends AdCampaignSummary {
  format: 'image' | 'text';
  sizes: string[];
  hasArtwork: boolean;
  artworkRevision?: string | null;
  businessName: string;
  description: string;
  destinationUrl: string;
  destinationHostname: string;
  // Set only while the ad wallet is switched on.
  usesWallet?: boolean;
}

export interface AdminAdCampaignItem extends AdCampaignDetail {
  ownerEmail: string;
  rejectedAt: string | null;
}

export interface AdminAdCampaignListResponse {
  items: AdminAdCampaignItem[];
  total: number;
  limit: number;
  offset: number;
}

export function getCampaignDisplayStatus(
  campaign: Pick<
    AdCampaignSummary,
    'status' | 'deliveryState' | 'remainingPaise'
  >,
  usesWallet = false,
): {
  key: 'awaiting-payment' | 'live' | 'paused' | 'rejected' | 'out-of-budget';
  label: string;
} {
  // Pausing a wallet ad empties it, which must not read as unpaid or used up.
  if (usesWallet && campaign.deliveryState === 'paused') {
    return { key: 'paused', label: 'Paused' };
  }
  if (campaign.status !== 'funded') {
    return { key: 'awaiting-payment', label: 'Awaiting payment' };
  }
  if (campaign.deliveryState === 'rejected') {
    return { key: 'rejected', label: 'Rejected (by Hodivo)' };
  }
  if (campaign.remainingPaise <= 0) {
    return { key: 'out-of-budget', label: 'Out of budget' };
  }
  if (campaign.deliveryState === 'paused') {
    return { key: 'paused', label: 'Paused' };
  }
  return { key: 'live', label: 'Live' };
}

export function canOwnerDeleteCampaign(
  campaign: Pick<
    AdCampaignSummary,
    'fundedPaise' | 'spentPaise' | 'checkoutStarted'
  >,
): boolean {
  return (
    campaign.fundedPaise <= campaign.spentPaise && !campaign.checkoutStarted
  );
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

export async function getAdCampaign(
  id: string,
  signal?: AbortSignal,
): Promise<AdCampaignDetail> {
  return readAdDraftResponse<AdCampaignDetail>(
    await fetch(`/api/ad-campaigns/${encodeURIComponent(id)}`, { signal }),
  );
}

type CampaignArtwork = Pick<AdCampaignDetail, 'id' | 'artworkRevision'>;

// Naming the revision makes an edited image a new address, so no cache shows the old one.
function artworkPath({ id, artworkRevision }: CampaignArtwork, size: AdSizeId) {
  const path = `${encodeURIComponent(id)}/artwork/${encodeURIComponent(size)}`;
  return artworkRevision
    ? `${path}?v=${encodeURIComponent(artworkRevision)}`
    : path;
}

export function adCampaignArtworkUrl(
  campaign: CampaignArtwork,
  size: AdSizeId,
): string {
  return `/api/ad-campaigns/${artworkPath(campaign, size)}`;
}

export async function pauseAdCampaign(id: string): Promise<AdCampaignSummary> {
  return readAdDraftResponse<AdCampaignSummary>(
    await fetch(`/api/ad-campaigns/${encodeURIComponent(id)}/pause`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );
}

export async function resumeAdCampaign(id: string) {
  return readFundingResponse(
    await fetch(`/api/ad-campaigns/${encodeURIComponent(id)}/resume`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );
}

export async function deleteAdCampaign(
  id: string,
): Promise<{ deletedId: string }> {
  return readAdDraftResponse<{ deletedId: string }>(
    await fetch(`/api/ad-campaigns/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );
}

export function adminAdCampaignArtworkUrl(
  campaign: CampaignArtwork,
  size: AdSizeId,
): string {
  return `/api/admin/ad-campaigns/${artworkPath(campaign, size)}`;
}

export async function rejectAdminAdCampaign(
  id: string,
  reason?: string,
): Promise<AdCampaignSummary> {
  const trimmed = reason?.trim();
  return readAdDraftResponse<AdCampaignSummary>(
    await fetch(`/api/admin/ad-campaigns/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(trimmed ? { reason: trimmed } : {}),
    }),
  );
}

export async function restoreAdminAdCampaign(
  id: string,
): Promise<AdCampaignSummary> {
  return readAdDraftResponse<AdCampaignSummary>(
    await fetch(`/api/admin/ad-campaigns/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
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
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(retryAttempt === undefined ? {} : { retryAttempt }),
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
  campaign?: AdCampaignSummary;
}

export async function checkCampaignPayment(
  id: string,
  callback?: RazorpayCheckoutCallback,
) {
  return readAdDraftResponse<CampaignConfirmation>(
    await fetch(`/api/ad-campaigns/${encodeURIComponent(id)}/confirm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(callback ?? {}),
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
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );
}

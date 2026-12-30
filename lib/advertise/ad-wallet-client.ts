import type {
  AdCampaignSummary,
  CampaignConfirmation,
  RazorpayCheckoutCallback,
  RazorpayCheckoutOrder,
} from './ad-campaign-client';
import { readAdDraftResponse } from './ad-draft-client';

export interface AdWallet {
  balancePaise: number;
  entries: {
    id: string;
    kind: 'TOPUP' | 'ALLOCATE' | 'RELEASE' | 'REFUND' | 'ADJUSTMENT';
    amountPaise: number;
    createdAt: string;
  }[];
}

export interface AdWalletTopup {
  id: string;
  preparation: 'ready' | 'pending' | 'paid' | 'preparing' | 'rejected';
  order: RazorpayCheckoutOrder | null;
}

export type FundingResult =
  | (AdCampaignSummary & { shortfallPaise?: undefined })
  | { shortfallPaise: number };

function postJson(url: string, body: unknown) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// Null means the wallet is switched off, so the screens stay as they were.
export async function getAdWallet(): Promise<AdWallet | null> {
  const response = await fetch('/api/ad-wallet');
  return response.status === 404 ? null : readAdDraftResponse(response);
}

// Answers can arrive out of order; only the latest request returns a result.
export function createWalletLoader() {
  let latest = 0;
  return async () => {
    const request = ++latest;
    const result = await getAdWallet().then(
      (wallet) => ({ failed: false as const, wallet }),
      () => ({ failed: true as const }),
    );
    return request === latest ? result : undefined;
  };
}

export async function prepareAdWalletTopup(request: {
  amountPaise: number;
  requestId: string;
}) {
  return readAdDraftResponse<AdWalletTopup>(
    await postJson('/api/ad-wallet/topups', request),
  );
}

export async function confirmAdWalletTopup(
  id: string,
  callback?: RazorpayCheckoutCallback,
) {
  return readAdDraftResponse<Pick<CampaignConfirmation, 'state'>>(
    await postJson(
      `/api/ad-wallet/topups/${encodeURIComponent(id)}/confirm`,
      callback ?? {},
    ),
  );
}

// A balance that is too low is an answer the screen acts on, not an error.
export async function readFundingResponse(
  response: Response,
): Promise<FundingResult> {
  if (response.status === 409) {
    const body = await response
      .clone()
      .json()
      .catch(() => null);
    if (typeof body?.shortfallPaise === 'number')
      return { shortfallPaise: body.shortfallPaise };
  }
  return readAdDraftResponse(response);
}

export async function changeAdBudget(
  id: string,
  request: { budgetPaise: number; requestId: string },
) {
  return readFundingResponse(
    await postJson(
      `/api/ad-campaigns/${encodeURIComponent(id)}/budget`,
      request,
    ),
  );
}

// Retrying the same amount reuses its ID, so the server never moves the money
// twice. Call `finish` once an answer is final, so the next change is a new one.
export function createMoneyRequests() {
  let current: { paise: number; requestId: string } | undefined;
  return {
    idFor(paise: number) {
      if (current?.paise !== paise)
        current = { paise, requestId: crypto.randomUUID() };
      return current.requestId;
    },
    finish() {
      current = undefined;
    },
  };
}

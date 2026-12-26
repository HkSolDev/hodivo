import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  applyPaymentConfirmationState,
  CampaignPayment,
} from '../app/advertise/campaign-payment';
import type { AdCampaignSummary } from '../lib/advertise/ad-campaign-client';

const baseCampaign: AdCampaignSummary = {
  id: '0ae2d8a5-3496-4d02-a51b-937ed9e797a4',
  draftId: '1ae2d8a5-3496-4d02-a51b-937ed9e797a4',
  headline: 'Test campaign',
  budgetPaise: 50000,
  fundedPaise: 0,
  spentPaise: 0,
  remainingPaise: 0,
  checkoutStarted: false,
  status: 'awaiting-payment',
};

const fundedCampaign: AdCampaignSummary = {
  ...baseCampaign,
  fundedPaise: 50000,
  spentPaise: 12050,
  remainingPaise: 37950,
  checkoutStarted: true,
  status: 'funded',
};

test('applyPaymentConfirmationState transitions through pending, rejected, captured, and ignores stale responses after capture', () => {
  const pending = applyPaymentConfirmationState(undefined, {
    state: 'pending',
  });
  assert.deepEqual(pending, {
    confirmedCampaign: undefined,
    confirmation: 'pending',
    paymentPending: true,
  });

  const failed = applyPaymentConfirmationState(undefined, {
    state: 'failed',
  });
  assert.deepEqual(failed, {
    confirmedCampaign: undefined,
    confirmation: 'failed',
    paymentPending: 'check-checkout-status',
  });

  const awaiting = applyPaymentConfirmationState(undefined, {
    state: 'awaiting',
  });
  assert.deepEqual(awaiting, {
    confirmedCampaign: undefined,
    confirmation: 'awaiting',
    paymentPending: 'check-checkout-status',
  });

  const capturedWithSummary = applyPaymentConfirmationState(undefined, {
    state: 'captured',
    campaign: fundedCampaign,
  });
  assert.deepEqual(capturedWithSummary, {
    confirmedCampaign: fundedCampaign,
    confirmation: 'captured',
    paymentPending: true,
  });

  const capturedWithoutSummary = applyPaymentConfirmationState(fundedCampaign, {
    state: 'captured',
  });
  assert.deepEqual(capturedWithoutSummary, {
    confirmedCampaign: fundedCampaign,
    confirmation: 'captured',
    paymentPending: true,
  });

  for (const staleState of ['pending', 'failed', 'awaiting'] as const) {
    const afterCapture = applyPaymentConfirmationState(fundedCampaign, {
      state: staleState,
    });
    assert.deepEqual(afterCapture, {
      confirmedCampaign: fundedCampaign,
      confirmation: 'captured',
      paymentPending: true,
    });
  }
});

test('CampaignPayment renders awaiting-payment modes and funded campaign summary', () => {
  const newAdHtml = renderToStaticMarkup(
    createElement(CampaignPayment, {
      createCampaign: async () => baseCampaign,
    }),
  );
  assert.match(newAdHtml, /Continue to checkout/);
  assert.doesNotMatch(newAdHtml, /Check payment/);

  const myAdsHtml = renderToStaticMarkup(
    createElement(CampaignPayment, {
      campaign: baseCampaign,
    }),
  );
  assert.match(myAdsHtml, /Awaiting payment/);
  assert.match(myAdsHtml, /Prepare checkout/);
  assert.doesNotMatch(myAdsHtml, /Check payment/);

  const myAdsStartedHtml = renderToStaticMarkup(
    createElement(CampaignPayment, {
      campaign: { ...baseCampaign, checkoutStarted: true },
    }),
  );
  assert.match(myAdsStartedHtml, /Prepare checkout/);
  assert.match(myAdsStartedHtml, /Check payment/);

  const fundedHtml = renderToStaticMarkup(
    createElement(CampaignPayment, {
      campaign: fundedCampaign,
    }),
  );
  assert.match(
    fundedHtml,
    /Funded ₹500\.00 · Spent ₹120\.50 · Remaining ₹379\.50/,
  );
  assert.doesNotMatch(fundedHtml, /<button/);
});

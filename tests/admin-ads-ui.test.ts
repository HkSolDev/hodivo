import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  canOwnerDeleteCampaign,
  getCampaignDisplayStatus,
  type AdminAdCampaignItem,
} from '../lib/advertise/ad-campaign-client';
import { AdminAdsView } from '../app/admin/ads/admin-ads-view';

const baseItem: AdminAdCampaignItem = {
  id: '11111111-1111-4111-8111-111111111111',
  draftId: '22222222-2222-4222-8222-222222222222',
  headline: 'Active Mock Tests',
  budgetPaise: 50000,
  fundedPaise: 50000,
  spentPaise: 10000,
  remainingPaise: 40000,
  checkoutStarted: true,
  status: 'funded',
  deliveryState: 'active',
  format: 'image',
  sizes: ['compact'],
  hasArtwork: true,
  businessName: 'Hodivo Prep',
  description: 'Daily practice',
  destinationUrl: 'https://hodivo.app/papers',
  destinationHostname: 'hodivo.app',
  ownerEmail: 'owner@example.com',
  rejectedAt: null,
  rejectedReason: null,
};

test('getCampaignDisplayStatus handles all campaign states', () => {
  assert.deepEqual(
    getCampaignDisplayStatus({
      status: 'awaiting-payment',
      deliveryState: 'active',
      remainingPaise: 0,
    }),
    { key: 'awaiting-payment', label: 'Awaiting payment' },
  );
  assert.deepEqual(
    getCampaignDisplayStatus({
      status: 'funded',
      deliveryState: 'rejected',
      remainingPaise: 1000,
    }),
    { key: 'rejected', label: 'Rejected (by Hodivo)' },
  );
  assert.deepEqual(
    getCampaignDisplayStatus({
      status: 'funded',
      deliveryState: 'active',
      remainingPaise: 0,
    }),
    { key: 'out-of-budget', label: 'Out of budget' },
  );
  assert.deepEqual(
    getCampaignDisplayStatus({
      status: 'funded',
      deliveryState: 'paused',
      remainingPaise: 1000,
    }),
    { key: 'paused', label: 'Paused' },
  );
  assert.deepEqual(
    getCampaignDisplayStatus({
      status: 'funded',
      deliveryState: 'active',
      remainingPaise: 1000,
    }),
    { key: 'live', label: 'Live' },
  );
});

test('canOwnerDeleteCampaign allows delete only when no balance remains and checkout not started', () => {
  assert.equal(
    canOwnerDeleteCampaign({
      fundedPaise: 0,
      spentPaise: 0,
      checkoutStarted: false,
    }),
    true,
  );
  assert.equal(
    canOwnerDeleteCampaign({
      fundedPaise: 1000,
      spentPaise: 1000,
      checkoutStarted: false,
    }),
    true,
  );
  assert.equal(
    canOwnerDeleteCampaign({
      fundedPaise: 1000,
      spentPaise: 500,
      checkoutStarted: false,
    }),
    false,
  );
  assert.equal(
    canOwnerDeleteCampaign({
      fundedPaise: 0,
      spentPaise: 0,
      checkoutStarted: true,
    }),
    false,
  );
});

test('AdminAdsView renders active reject control, rejected restore control, and escapes HTML in reason', () => {
  const html = renderToStaticMarkup(
    createElement(AdminAdsView, {
      initialItems: [
        baseItem,
        {
          ...baseItem,
          id: '33333333-3333-4333-8333-333333333333',
          headline: 'Rejected Campaign',
          deliveryState: 'rejected',
          rejectedAt: '2026-12-24T00:00:00.000Z',
          rejectedReason: '<script>alert("xss")</script> Policy violation',
        },
      ],
      total: 2,
      error: null,
    }),
  );

  assert.match(html, /Active Mock Tests/);
  assert.match(html, /owner@example\.com/);
  assert.match(
    html,
    /src="\/api\/admin\/ad-campaigns\/11111111-1111-4111-8111-111111111111\/artwork\/compact"/,
  );
  assert.doesNotMatch(html, /<main[\s>]/);
  assert.match(html, /<span>Reason \(optional\)<\/span>/);
  assert.match(html, /maxLength="300"/);
  assert.match(html, />Reject<\/button>/);
  assert.match(html, /Rejected Campaign/);
  assert.match(html, />Restore<\/button>/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(
    html,
    /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt; Policy violation/,
  );
});

test('AdminAdsView renders error state without empty queue message', () => {
  const html = renderToStaticMarkup(
    createElement(AdminAdsView, {
      initialItems: [],
      total: 0,
      error: 'Ad moderation request failed (503).',
    }),
  );
  assert.match(html, /role="alert"/);
  assert.match(html, /Ad moderation request failed \(503\)\./);
  assert.doesNotMatch(html, /No ad campaigns found\./);
});

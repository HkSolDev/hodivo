import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkCampaignCheckout,
  checkCampaignPayment,
  prepareCampaignCheckout,
} from '../lib/advertise/ad-campaign-client';

test('ad campaign client always sends JSON content-type and object body on POST actions', async (context) => {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return Response.json({});
  };
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const campaignId = '0ae2d8a5-3496-4d02-a51b-937ed9e797a4';
  await prepareCampaignCheckout(campaignId);
  await prepareCampaignCheckout(campaignId, 2);
  await checkCampaignCheckout(campaignId);
  await checkCampaignPayment(campaignId);
  await checkCampaignPayment(campaignId, {
    razorpay_order_id: 'order_123456',
    razorpay_payment_id: 'pay_123456',
    razorpay_signature: 'a'.repeat(64),
  });

  assert.equal(calls.length, 5);
  for (const call of calls) {
    assert.equal(call.init?.method, 'POST');
    const headers = new Headers(call.init?.headers);
    assert.equal(headers.get('content-type'), 'application/json');
  }
  assert.equal(calls[0]?.init?.body, '{}');
  assert.equal(calls[1]?.init?.body, JSON.stringify({ retryAttempt: 2 }));
  assert.equal(calls[2]?.init?.body, '{}');
  assert.equal(calls[3]?.init?.body, '{}');
  assert.equal(
    calls[4]?.init?.body,
    JSON.stringify({
      razorpay_order_id: 'order_123456',
      razorpay_payment_id: 'pay_123456',
      razorpay_signature: 'a'.repeat(64),
    }),
  );
});

test('checkCampaignPayment returns captured summary or pending state', async (context) => {
  const originalFetch = globalThis.fetch;
  const campaignSummary = {
    id: '0ae2d8a5-3496-4d02-a51b-937ed9e797a4',
    draftId: '1ae2d8a5-3496-4d02-a51b-937ed9e797a4',
    headline: 'Test ad',
    budgetPaise: 50000,
    status: 'funded' as const,
    fundedPaise: 50000,
    spentPaise: 0,
    remainingPaise: 50000,
    checkoutStarted: true,
  };
  let nextResponse: unknown = { state: 'captured', campaign: campaignSummary };
  globalThis.fetch = async () => Response.json(nextResponse);
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const captured = await checkCampaignPayment(campaignSummary.id);
  assert.deepEqual(captured, {
    state: 'captured',
    campaign: campaignSummary,
  });

  nextResponse = { state: 'pending' };
  const pending = await checkCampaignPayment(campaignSummary.id);
  assert.deepEqual(pending, { state: 'pending' });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { findCapturedCampaignPayment } from '../src/lib/razorpay-test.js';

test('only a captured, unrefunded INR payment for the saved order and budget funds the campaign', () => {
  const payment = {
    id: 'pay_test123',
    order_id: 'order_test123',
    amount: 100,
    currency: 'INR',
    status: 'captured',
    amount_refunded: 0,
  };
  const verify = (candidate: unknown) =>
    findCapturedCampaignPayment({ items: [candidate] }, 'order_test123', 100);
  assert.equal(verify(payment), payment.id);
  for (const invalid of [
    { amount: 99 },
    { amount: '100' },
    { currency: 'USD' },
    { order_id: 'order_other' },
    { status: 'authorized' },
    { amount_refunded: 1 },
    { id: 'wrong' },
  ]) {
    assert.equal(verify({ ...payment, ...invalid }), undefined);
  }
  assert.equal(verify(null), undefined);
});

test('checkout permits only an empty payment list or matching failed payments', async () => {
  const { canOpenRazorpayCheckout } =
    await import('../src/lib/razorpay-test.js');
  const payment = {
    id: 'pay_test123',
    order_id: 'order_test123',
    amount: 100,
    currency: 'INR',
    status: 'failed',
  };
  const eligible = (response: unknown) =>
    canOpenRazorpayCheckout(response, payment.order_id, payment.amount);
  assert.equal(eligible({ count: 0, items: [] }), true);
  assert.equal(eligible({ count: 1, items: [payment] }), true);
  for (const status of [
    'created',
    'authorized',
    'captured',
    'refunded',
    'unknown',
  ]) {
    assert.equal(
      eligible({ count: 1, items: [{ ...payment, status }] }),
      false,
    );
  }
  assert.equal(
    eligible({ count: 1, items: [{ ...payment, order_id: 'order_other' }] }),
    false,
  );
  assert.equal(eligible({ count: 2, items: [payment] }), false);
  assert.equal(eligible(null), false);
});

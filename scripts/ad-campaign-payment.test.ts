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

import assert from 'node:assert/strict';
import test from 'node:test';
import { decideAdDeliveryCharge } from '../lib/advertise/ad-delivery-charge.js';

const empty = { viewCounted: false, clickCounted: false };

test('a qualified view and click share one 50 paise charge', () => {
  assert.deepEqual(decideAdDeliveryCharge('view', empty, 50n), {
    outcome: 'counted',
    chargePaise: 1n,
  });
  assert.deepEqual(
    decideAdDeliveryCharge('click', { ...empty, viewCounted: true }, 49n),
    { outcome: 'counted', chargePaise: 49n },
  );
  assert.deepEqual(decideAdDeliveryCharge('click', empty, 50n), {
    outcome: 'counted',
    chargePaise: 50n,
  });
  assert.deepEqual(
    decideAdDeliveryCharge('view', { ...empty, clickCounted: true }, 0n),
    { outcome: 'counted', chargePaise: 0n },
  );
});

test('repeat and unaffordable events leave spend and counts unchanged', () => {
  assert.deepEqual(
    decideAdDeliveryCharge('view', { ...empty, viewCounted: true }, 50n),
    { outcome: 'duplicate', chargePaise: 0n },
  );
  assert.deepEqual(
    decideAdDeliveryCharge('click', { ...empty, clickCounted: true }, 50n),
    { outcome: 'duplicate', chargePaise: 0n },
  );
  assert.deepEqual(
    decideAdDeliveryCharge('click', { ...empty, viewCounted: true }, 48n),
    { outcome: 'insufficient-balance', chargePaise: 0n },
  );
  assert.deepEqual(decideAdDeliveryCharge('view', empty, 0n), {
    outcome: 'insufficient-balance',
    chargePaise: 0n,
  });
});

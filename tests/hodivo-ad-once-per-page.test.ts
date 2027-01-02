import assert from 'node:assert/strict';
import test from 'node:test';
import { claimAd } from '../components/ads/hodivo-direct-ad';

const ad = (deliveryId: string, headline = 'Coaching') => ({
  deliveryId,
  headline,
  imageUrl: null,
});

test('a campaign fills one slot per page, even if that slot reloads', () => {
  assert.equal(claimAd(ad('1')), true);
  assert.equal(claimAd(ad('2')), false);
  assert.equal(claimAd(ad('3', 'Books')), true);
});

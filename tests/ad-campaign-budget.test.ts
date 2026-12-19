import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatCampaignMoney,
  getCampaignBudget,
} from '../lib/advertise/campaign-budget';

test('campaign budget shows separate limits on one shared balance', () => {
  assert.deepEqual(getCampaignBudget('1.00'), {
    paise: 100,
    views: 100,
    clicks: 2,
    viewsWithOneClick: 51,
  });
  assert.deepEqual(getCampaignBudget('1.49'), {
    paise: 149,
    views: 149,
    clicks: 2,
    viewsWithOneClick: 100,
  });
  assert.equal(formatCampaignMoney(150), '₹1.50');
});

test('campaign budget rejects invalid or inexact amounts', () => {
  for (const value of ['', '0.99', '1.001', '1e2', '-1', '90071992547409.92']) {
    assert.equal(getCampaignBudget(value), null, value);
  }
  assert.equal(getCampaignBudget('1.5')?.paise, 150);
  assert.equal(
    getCampaignBudget('90071992547409.91')?.paise,
    Number.MAX_SAFE_INTEGER,
  );
  assert.equal(
    formatCampaignMoney(Number.MAX_SAFE_INTEGER),
    '₹9,00,71,99,25,47,409.91',
  );
});

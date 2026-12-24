import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatCampaignMoney,
  getCampaignBudget,
  getCampaignDelivery,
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

test('formatCampaignMoney handles negative, fractional, and non-finite paise cleanly', () => {
  assert.equal(formatCampaignMoney(-1), '-₹0.01');
  assert.equal(formatCampaignMoney(-50), '-₹0.50');
  assert.equal(formatCampaignMoney(-150), '-₹1.50');
  assert.equal(formatCampaignMoney(-10050), '-₹100.50');
  assert.equal(formatCampaignMoney(-0), '₹0.00');
  assert.equal(formatCampaignMoney(-0.2), '₹0.00');
  assert.equal(formatCampaignMoney(123.4), '₹1.23');
  assert.equal(formatCampaignMoney(123.6), '₹1.24');
  assert.equal(formatCampaignMoney(Number.NaN), '₹0.00');
  assert.equal(formatCampaignMoney(Number.POSITIVE_INFINITY), '₹0.00');
});

test('getCampaignDelivery clamps estimates to zero below one click (50 paise)', () => {
  assert.deepEqual(getCampaignDelivery(49), {
    paise: 49,
    views: 0,
    clicks: 0,
    viewsWithOneClick: 0,
  });
  assert.deepEqual(getCampaignDelivery(50), {
    paise: 50,
    views: 50,
    clicks: 1,
    viewsWithOneClick: 1,
  });
  assert.deepEqual(getCampaignDelivery(0), {
    paise: 0,
    views: 0,
    clicks: 0,
    viewsWithOneClick: 0,
  });
  assert.deepEqual(getCampaignDelivery(-10), {
    paise: -10,
    views: 0,
    clicks: 0,
    viewsWithOneClick: 0,
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  jobFreshnessBoost,
  jobTrendingScore,
} from '../src/lib/job-trending-score.js';

test('older traffic contributes less without a seven-day cutoff', () => {
  assert.equal(jobTrendingScore([{ visitors: 40, daysAgo: 3 }], 0), 20);
  assert.equal(jobTrendingScore([{ visitors: 40, daysAgo: 9 }], 0), 5);
});

test('a recent burst can beat a higher historical count', () => {
  const railway = jobTrendingScore(
    [
      { visitors: 79, daysAgo: 3 },
      { visitors: 1, daysAgo: 0 },
    ],
    1,
  );
  const bank = jobTrendingScore(
    [
      { visitors: 5, daysAgo: 3 },
      { visitors: 30, daysAgo: 0 },
    ],
    30,
  );

  assert.ok(bank > railway);
});

test('a job without visitor data gets no score', () => {
  assert.equal(jobTrendingScore([], 0), 0);
});

test('freshness boost starts at 12 and halves every 3 days', () => {
  assert.equal(jobFreshnessBoost(0), 12);
  assert.equal(jobFreshnessBoost(3), 6);
  assert.equal(jobFreshnessBoost(6), 3);
  assert.equal(jobFreshnessBoost(-1), 0);
  assert.equal(jobFreshnessBoost(Number.NaN), 0);
});

test('a brand-new job with 0 visitors outranks an older low-traffic job', () => {
  const brandNew = jobTrendingScore([], 0, 0);
  const olderLowTraffic = jobTrendingScore([{ visitors: 2, daysAgo: 1 }], 0, 7);

  assert.ok(brandNew > olderLowTraffic);
});

test('a hot recent job outranks a brand-new job with 0 visitors', () => {
  const brandNew = jobTrendingScore([], 0, 0);
  const hotRecent = jobTrendingScore([{ visitors: 5, daysAgo: 0 }], 5, 3);

  assert.ok(hotRecent > brandNew);
});

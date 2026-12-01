import assert from 'node:assert/strict';
import test from 'node:test';
import { jobTrendingScore } from '../src/lib/job-trending-score.js';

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

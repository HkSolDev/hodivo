import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeJobVisitors } from '../src/lib/job-visitor-summary.js';

test('older visits stay in the total while a fresh burst wins Popular', () => {
  const railway = summarizeJobVisitors(
    { '2026-11-15': 79, '2026-12-01': 1 },
    '2026-12-01',
    1,
  );
  const bank = summarizeJobVisitors(
    { '2026-11-30': 5, '2026-12-01': 30 },
    '2026-12-01',
    30,
  );
  assert.equal(railway.total, 80);
  assert.equal(bank.total, 35);
  assert.ok(bank.score > railway.score);
  const later = summarizeJobVisitors(
    { '2026-11-30': 5, '2026-12-01': 30 },
    '2026-12-04',
    0,
  );
  assert.equal(later.total, 35);
  assert.ok(later.score < bank.score);
});

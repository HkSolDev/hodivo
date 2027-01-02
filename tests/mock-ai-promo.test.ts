import assert from 'node:assert/strict';
import test from 'node:test';
import { promoAllowed } from '../components/mock-tests/ai/promo-rules.js';

test('promo is allowed on eligible pages', () => {
  const now = Date.parse('2027-01-15T12:00:00+05:30');
  for (const path of [
    '/',
    '/jobs/x',
    '/mock-tests',
    '/mock-tests/ssc-cgl',
    '/profile',
  ]) {
    assert.equal(promoAllowed(path, now), true, path);
  }
});

test('promo is hidden during tests and on restricted pages', () => {
  const now = Date.parse('2027-01-15T12:00:00+05:30');
  for (const path of [
    '/mock-tests/ssc-cgl/set-1',
    '/mock-tests/timed-demo',
    '/typing/exam',
    '/sign-in',
    '/admin/review',
  ]) {
    assert.equal(promoAllowed(path, now), false, path);
  }
});

test('promo expires after the last second of January in India', () => {
  assert.equal(
    promoAllowed('/', Date.parse('2027-01-31T23:59:59+05:30')),
    true,
  );
  assert.equal(
    promoAllowed('/', Date.parse('2027-02-01T00:00:00+05:30')),
    false,
  );
});

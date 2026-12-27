import assert from 'node:assert/strict';
import { test } from 'node:test';
import { experienceText, label, payText } from '../lib/corporate/format.js';
import { listQuery, pageHref } from '../lib/corporate/list-query.js';
import type { CorporateCard } from '../lib/corporate/types.js';

test('ticked boxes become one comma list and empty fields are dropped', () => {
  const query = listQuery({
    q: '',
    workMode: ['hybrid', 'remote'],
    type: 'contract',
    utm_source: 'x',
  });
  assert.equal(query.toString(), 'workMode=hybrid%2Cremote&type=contract');
  assert.equal(pageHref(new URLSearchParams(), 1), '/corporate/jobs');
  assert.equal(pageHref(query, 2).endsWith('&page=2'), true);
});

test('wording never invents a missing fact', () => {
  assert.equal(label('ONSITE'), 'On-site');
  assert.equal(experienceText(null, null), 'Not stated');
  assert.equal(experienceText(2, 5), '2–5 years');
  assert.equal(experienceText(3, null), '3+ years');
  const none = { salaryMin: null, salaryMax: null, salaryCurrency: 'INR' };
  assert.equal(payText(none as CorporateCard), null);
});

test('paging keeps a chosen "All countries"', () => {
  const query = listQuery({ country: '' });
  assert.equal(pageHref(query, 2), '/corporate/jobs?country=&page=2');
});

test('a quick work mode button replaces the ticked work modes', () => {
  const ticked = { workMode: ['hybrid', 'onsite'], q: 'nurse' };
  assert.equal(
    String(listQuery({ ...ticked, mode: 'remote' })),
    'q=nurse&workMode=remote',
  );
  assert.equal(String(listQuery({ ...ticked, mode: '' })), 'q=nurse');
});

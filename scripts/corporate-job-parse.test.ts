import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCorporateJob } from '../src/lib/corporate-jobs/parse-job.js';

const valid = {
  company: { name: 'Example', careersUrl: 'https://example.com/careers' },
  title: 'Junior Accountant',
  employerTitle: 'Accountant I (AP)',
  seoTitle: 'Junior Accountant at Example, Amsterdam',
  seoDescription: 'Record payments at Example in Amsterdam. Hybrid role.',
  field: 'FINANCE',
  summary: 'Junior Accountant at Example in Amsterdam.',
  sourceUrl: 'https://example.com/careers/1?utm_source=x&id=7#top',
  applyUrl: 'https://example.com/careers/1/apply',
  countryCode: 'nl',
  city: 'Amsterdam',
};

const parse = (overrides: object = {}) =>
  parseCorporateJob({ ...valid, ...overrides });

await test('accepts a minimal job and leaves unstated values null', () => {
  const result = parse();
  assert.ok(result.ok);
  assert.equal(result.job.countryCode, 'NL');
  assert.equal(result.job.locationKey, 'nl||amsterdam');
  assert.equal(result.job.sourceUrl, 'https://example.com/careers/1?id=7');
  assert.equal(result.job.salaryMin, null);
  assert.equal(result.job.visaSponsorship, null);
  assert.deepEqual(result.job.mustHaveSkills, []);
});

await test('a remote job with no place gets the remote location key', () => {
  const result = parse({
    countryCode: null,
    city: null,
    remoteScope: 'WORLDWIDE',
  });
  assert.ok(result.ok);
  assert.equal(result.job.locationKey, 'remote');
});

await test('holds back jobs that are incomplete or wrong', () => {
  const bad: object[] = [
    { title: '  ' },
    { summary: null },
    { applyUrl: 'javascript:alert(1)' },
    { sourceUrl: 'http://example.com/1' },
    { field: 'IT' },
    { countryCode: null, city: null },
    { postedDate: '2026-02-30' },
    { salaryMin: 10, salaryMax: 5, salaryCurrency: 'EUR' },
    { salaryMin: 10 },
    { visaSponsorship: 'yes' },
    { mustHaveSkills: 'Excel' },
    { summary: 'x'.repeat(5000) },
  ];
  for (const overrides of bad) {
    assert.equal(parse(overrides).ok, false, JSON.stringify(overrides));
  }
});

await test('the sender cannot set values the backend owns', () => {
  for (const key of ['status', 'publishedAt', 'slug', 'locationKey']) {
    assert.equal(parse({ [key]: 'x' }).ok, false, key);
  }
  assert.equal(parseCorporateJob(null).ok, false);
});

await test('links keep what they need to open the right job', () => {
  const applyUrl = 'https://example.com/apply?utm_source=a&sig=x#/jobs/2';
  const result = parse({
    applyUrl,
    sourceUrl: 'https://example.com/careers?utm_medium=x#/jobs/2',
  });
  assert.ok(result.ok);
  assert.equal(result.job.applyUrl, applyUrl);
  assert.equal(result.job.sourceUrl, 'https://example.com/careers#/jobs/2');
});

await test('rejects values that would corrupt keys or codes', () => {
  const bad: object[] = [
    { region: 'a|b' },
    { countryCode: 'ß' },
    { salaryMin: 1, salaryCurrency: '1' },
    {
      countryCode: null,
      city: null,
      workMode: 'ONSITE',
      remoteScope: 'WORLDWIDE',
    },
    { company: { ...valid.company, googleJobsPermitted: true } },
  ];
  for (const overrides of bad) {
    assert.equal(parse(overrides).ok, false, JSON.stringify(overrides));
  }
});

await test('needs a plain title, the employer title and short search text', () => {
  const bad: object[] = [
    { employerTitle: null },
    { seoTitle: null },
    { seoDescription: null },
    { seoTitle: 'x'.repeat(71) },
    { seoDescription: 'x'.repeat(171) },
  ];
  for (const overrides of bad) {
    assert.equal(parse(overrides).ok, false, JSON.stringify(overrides));
  }
});

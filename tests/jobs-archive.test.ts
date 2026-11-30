import assert from 'node:assert/strict';
import test from 'node:test';
import {
  jobSearchParams,
  readJobFilters,
} from '../frontend/public-job-filters';
import {
  activeApplicationWhere,
  closedApplicationWhere,
} from '../src/lib/application-deadline';
import { buildSitemapEntries } from '../app/sitemap';

test('readJobFilters validates optional status and preserves default shape', () => {
  assert.deepEqual(readJobFilters(new URLSearchParams()), {
    q: '',
    qualification: '',
    sort: 'newest',
  });

  assert.deepEqual(readJobFilters(new URLSearchParams('status=closed')), {
    q: '',
    qualification: '',
    sort: 'newest',
    status: 'closed',
  });

  assert.equal(readJobFilters(new URLSearchParams('status=bogus')), null);
  assert.equal(
    readJobFilters(new URLSearchParams('status=open&status=closed')),
    null,
  );
});

test('jobSearchParams serializes non-open status and omits default open', () => {
  assert.equal(
    jobSearchParams({ q: '', qualification: '', sort: 'newest' }).toString(),
    'sort=newest',
  );
  assert.equal(
    jobSearchParams({
      q: '',
      qualification: '',
      sort: 'newest',
      status: 'open',
    }).toString(),
    'sort=newest',
  );
  assert.equal(
    jobSearchParams(
      {
        q: '',
        qualification: '',
        sort: 'newest',
        status: 'closed',
      },
      2,
    ).toString(),
    'sort=newest&status=closed&page=2',
  );
});

test('activeApplicationWhere and closedApplicationWhere share the same IST midnight cutoff', () => {
  const now = new Date('2026-11-30T10:00:00Z');
  const active = activeApplicationWhere(now);
  const closed = closedApplicationWhere(now);
  assert.deepEqual(active, {
    OR: [
      { applicationLastDate: null },
      { applicationLastDate: { gte: new Date('2026-11-30T00:00:00Z') } },
    ],
  });
  assert.deepEqual(closed, {
    applicationLastDate: { lt: new Date('2026-11-30T00:00:00Z') },
  });
});

test('buildSitemapEntries includes /jobs and /jobs/closed archive links', () => {
  const entries = buildSitemapEntries([], { origin: 'https://hodivo.app' });
  const urls = entries.map((e) => e.url);
  assert.ok(urls.includes('https://hodivo.app/jobs'));
  assert.ok(urls.includes('https://hodivo.app/jobs/closed'));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findExistingJob } from '../src/lib/corporate-jobs/find-existing-job.js';
import { recordCheck } from '../src/lib/corporate-jobs/record-check.js';
import type {
  CorporateJobIdentity,
  CorporateJobState,
} from '../src/lib/corporate-jobs/types.js';
import {
  VISIBLE_DAYS,
  isVisible,
} from '../src/lib/corporate-jobs/visibility.js';

const day0 = new Date('2026-12-01T00:00:00.000Z');
const day = (days: number) => new Date(day0.getTime() + days * 86_400_000);

const makeJob = (
  overrides: Partial<CorporateJobState> = {},
): CorporateJobState => ({
  status: 'LIVE',
  publishedAt: day0,
  lastSeenAt: day0,
  lastCheckedAt: day0,
  failedChecks: 0,
  removedAt: null,
  ...overrides,
});

await test('isVisible ends 14 days after publishedAt and hides non-LIVE jobs', () => {
  const live = makeJob();
  assert.equal(
    isVisible(live, new Date(day(VISIBLE_DAYS).getTime() - 1)),
    true,
  );
  assert.equal(isVisible(live, day(VISIBLE_DAYS)), false);
  assert.equal(isVisible(makeJob({ status: 'EXPIRED' }), day(1)), false);
  assert.equal(
    isVisible(makeJob({ status: 'REMOVED', removedAt: day(1) }), day(1)),
    false,
  );
});

await test('FAILED check never changes status or removes a job, even many in a row', () => {
  let job = makeJob();
  for (let i = 1; i <= 10; i++) {
    job = recordCheck(job, 'FAILED', day(i));
    assert.equal(job.status, 'LIVE');
    assert.equal(job.removedAt, null);
    assert.equal(job.failedChecks, i);
  }
  assert.equal(job.lastSeenAt.getTime(), day0.getTime());
  assert.equal(job.lastCheckedAt.getTime(), day(10).getTime());
});

await test('GONE removes and SEEN after removal restores without changing publishedAt', () => {
  const removed = recordCheck(makeJob(), 'GONE', day(2));
  assert.equal(removed.status, 'REMOVED');
  assert.equal(removed.removedAt?.getTime(), day(2).getTime());

  const restored = recordCheck({ ...removed, failedChecks: 3 }, 'SEEN', day(5));
  assert.equal(restored.status, 'LIVE');
  assert.equal(restored.removedAt, null);
  assert.equal(restored.failedChecks, 0);
  assert.equal(restored.publishedAt.getTime(), day0.getTime());
  assert.equal(restored.lastSeenAt.getTime(), day(5).getTime());
});

await test('findExistingJob matches by ID or sourceUrl when ID appears later, scoped by company and city', () => {
  const stored: CorporateJobIdentity[] = [
    {
      companyId: 'acme',
      employerJobId: null,
      sourceUrl: 'https://acme.test/jobs/1',
      locationKey: 'blr',
    },
    {
      companyId: 'acme',
      employerJobId: 'J2',
      sourceUrl: 'https://acme.test/jobs/2',
      locationKey: 'blr',
    },
  ];

  const matchedLateId = findExistingJob(stored, {
    companyId: 'acme',
    employerJobId: 'J1',
    sourceUrl: 'https://acme.test/jobs/1',
    locationKey: 'blr',
  });
  assert.equal(matchedLateId, stored[0]);

  const matchedById = findExistingJob(stored, {
    companyId: 'acme',
    employerJobId: 'J2',
    sourceUrl: 'https://acme.test/jobs/2?ref=new',
    locationKey: 'blr',
  });
  assert.equal(matchedById, stored[1]);

  assert.equal(
    findExistingJob(stored, {
      companyId: 'acme',
      employerJobId: 'J1',
      sourceUrl: 'https://acme.test/jobs/1',
      locationKey: 'hyd',
    }),
    undefined,
  );
  assert.equal(
    findExistingJob(stored, {
      companyId: 'other',
      employerJobId: 'J1',
      sourceUrl: 'https://acme.test/jobs/1',
      locationKey: 'blr',
    }),
    undefined,
  );
});

await test('seeing a job again never extends or reopens its 14 days', () => {
  const late = day(VISIBLE_DAYS + 1);
  const seen = recordCheck(makeJob(), 'SEEN', late);
  assert.equal(isVisible(seen, late), false);
  assert.equal(seen.lastCheckedAt.getTime(), late.getTime());

  const expired = recordCheck(makeJob({ status: 'EXPIRED' }), 'SEEN', late);
  assert.equal(expired.status, 'EXPIRED');
});

await test('FAILED leaves a removed job exactly as it was', () => {
  const removed = makeJob({ status: 'REMOVED', removedAt: day(1) });
  const after = recordCheck(removed, 'FAILED', day(2));
  assert.equal(after.status, 'REMOVED');
  assert.equal(after.removedAt?.getTime(), day(1).getTime());
});

await test('findExistingJob falls back to URL only when an ID is missing', () => {
  const job = (employerJobId: string | null): CorporateJobIdentity => ({
    companyId: 'acme',
    employerJobId,
    sourceUrl: 'https://acme.test/jobs/1',
    locationKey: 'blr',
  });
  const stored = [job('J1')];
  assert.equal(findExistingJob(stored, job(null)), stored[0]);
  assert.equal(findExistingJob(stored, job('J9')), undefined);
  assert.equal(
    findExistingJob(stored, { ...job('J1'), locationKey: 'hyd' }),
    undefined,
  );
});

await test('after 14 days any check takes a job off, and it never comes back', () => {
  const late = day(VISIBLE_DAYS);
  for (const result of ['SEEN', 'FAILED'] as const) {
    assert.equal(recordCheck(makeJob(), result, late).status, 'EXPIRED');
  }
  const gone = recordCheck(makeJob({ status: 'EXPIRED' }), 'GONE', late);
  assert.notEqual(recordCheck(gone, 'SEEN', late).status, 'LIVE');
});

await test('a job does not show before its publish time', () => {
  assert.equal(isVisible(makeJob(), new Date(day0.getTime() - 1)), false);
});

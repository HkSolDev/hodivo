import assert from 'node:assert/strict';
import test from 'node:test';
import {
  jobFreshnessBoost,
  jobTrendingScore,
} from '../src/lib/job-trending-score.js';
import { listPublicJobs } from '../src/lib/public-jobs.js';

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

function createFakeListingDb(
  rows: ReadonlyArray<{
    id: string;
    publishedAt: Date | null;
    reviewedAt?: Date | null;
    postName: string;
  }>,
) {
  const fullRows = rows.map((row) => ({
    ...row,
    slug: row.id,
    organization: 'Test Org',
    postGroup: null,
    payLevel: null,
    vacancies: 10,
    applicationLastDate: null,
    officialPostedDate: row.publishedAt,
    ageAsOnDate: null,
    minAge: 18,
    maxAge: 30,
    educationRequired: null,
    minEducationLevel: null,
    minMarksPercent: null,
    examKey: null,
    reviewedDetails: null,
    source: {
      name: 'Test Source',
      url: 'https://example.gov.in/jobs',
      notificationPdfUrl: null,
      officialSiteUrl: null,
      applyUrl: null,
      fetchedAt: row.publishedAt ?? new Date(0),
    },
  }));
  const tx = {
    post: {
      count: async () => fullRows.length,
      findMany: async (args?: {
        where?: { id?: { in?: string[] } };
        select?: Record<string, unknown>;
      }) => {
        const ids = args?.where?.id?.in;
        if (ids) {
          const allowed = new Set(ids);
          return fullRows.filter((row) => allowed.has(row.id));
        }
        return fullRows.map((row) =>
          args?.select && !('source' in args.select)
            ? { id: row.id, publishedAt: row.publishedAt }
            : row,
        );
      },
    },
  };
  return {
    $transaction: async <T>(fn: (client: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as Parameters<typeof listPublicJobs>[3];
}

test('listPublicJobs applies freshness boost immediately to newly published jobs absent from trendingScores', async () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const db = createFakeListingDb([
    { id: 'new-newer', publishedAt: now, postName: 'New Job A' },
    {
      id: 'new-older',
      publishedAt: new Date(now.getTime() - 5 * 60_000),
      postName: 'New Job B',
    },
    {
      id: 'hot-recent',
      publishedAt: new Date(now.getTime() - 3 * 86_400_000),
      postName: 'Hot Recent Job',
    },
    {
      id: 'older-low-traffic',
      publishedAt: new Date(now.getTime() - 7 * 86_400_000),
      postName: 'Older Low Traffic Job',
    },
  ]);
  const trendingScores = new Map([
    ['hot-recent', 26],
    ['older-low-traffic', 4],
  ]);

  const result = await listPublicJobs(
    1,
    10,
    { sort: 'newest', status: 'open' },
    db,
    now,
    trendingScores,
  );

  assert.deepEqual(
    result.data.map((job) => job.id),
    ['hot-recent', 'new-newer', 'new-older', 'older-low-traffic'],
  );
});

test('listPublicJobs exposes only lastUpdatedAt from reviewedAt then publishedAt', async () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const reviewedAt = new Date('2026-12-09T10:00:00Z');
  const publishedAt = new Date('2026-12-01T10:00:00Z');
  const db = createFakeListingDb([
    {
      id: 'reviewed',
      publishedAt,
      reviewedAt,
      postName: 'Reviewed Job',
    },
    {
      id: 'published',
      publishedAt,
      reviewedAt: null,
      postName: 'Published Job',
    },
    {
      id: 'undated',
      publishedAt: null,
      reviewedAt: null,
      postName: 'Undated Job',
    },
  ]);

  const result = await listPublicJobs(
    1,
    10,
    { sort: 'newest', status: 'open' },
    db,
    now,
    new Map([['reviewed', 10]]),
  );
  const byId = new Map(result.data.map((job) => [job.id, job]));
  assert.equal(byId.get('reviewed')?.lastUpdatedAt, reviewedAt.toISOString());
  assert.equal(byId.get('published')?.lastUpdatedAt, publishedAt.toISOString());
  assert.equal(byId.get('undated')?.lastUpdatedAt, null);
  for (const job of result.data) {
    assert.equal('reviewedAt' in job, false);
    assert.equal('publishedAt' in job, false);
  }
});

test('listPublicJobs does not boost uncached posts missing publishedAt or scheduled in the future', async () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const db = createFakeListingDb([
    {
      id: 'future-post',
      publishedAt: new Date(now.getTime() + 60 * 60_000),
      postName: 'Future Scheduled Job',
    },
    { id: 'null-post', publishedAt: null, postName: 'Unpublished Null Job' },
    {
      id: 'older-low-traffic',
      publishedAt: new Date(now.getTime() - 7 * 86_400_000),
      postName: 'Older Low Traffic Job',
    },
  ]);
  const trendingScores = new Map([['older-low-traffic', 4]]);

  const result = await listPublicJobs(
    1,
    10,
    { sort: 'newest', status: 'open' },
    db,
    now,
    trendingScores,
  );

  assert.deepEqual(
    result.data.map((job) => job.id),
    ['older-low-traffic', 'future-post', 'null-post'],
  );
});

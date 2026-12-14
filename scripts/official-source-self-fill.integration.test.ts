import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PrismaClient } from '../generated/prisma/index.js';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  buildSelfFillBundleId,
  runSelfFillAttemptForListing,
} from '../src/lib/official-source-self-fill-service.js';
import { runDeadlineSelfFillRetryEntryPoint } from './run-deadline-self-fill-retries.js';

const LOCAL_DB_URL =
  process.env.LOCAL_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
if (
  !LOCAL_DB_URL ||
  (!LOCAL_DB_URL.includes('127.0.0.1') && !LOCAL_DB_URL.includes('localhost'))
) {
  throw new Error(
    'LOCAL_TEST_DATABASE_URL or TEST_DATABASE_URL must point to a local PostgreSQL instance (localhost/127.0.0.1). Refusing to run against remote DB.',
  );
}

const adapter = new PrismaPg({ connectionString: LOCAL_DB_URL });
const prisma = new PrismaClient({ adapter });

const IBPS_PORTAL_URL = 'https://ibpsreg.ibps.in/iebsrdaug26/';
const IBPS_ADVT = 'HRM/DM/SRD/2026-27/04';
const IBPS_HTML = `<html><body>
  <h1>EXIM Bank Recruitment — Advt. No. ${IBPS_ADVT}</h1>
  <table>
    <tr><th>Event</th><th>Date</th></tr>
    <tr><td>Closure of registration of application</td><td>21/10/2026</td></tr>
    <tr><td>Last date for printing your application</td><td>05/11/2026</td></tr>
  </table>
</body></html>`;

before(async () => {
  await prisma.notificationDelivery.deleteMany();
  await prisma.notificationOutboxEvent.deleteMany();
  await prisma.automatedNoticeRecord.deleteMany();
  await prisma.post.deleteMany();
  await prisma.source.deleteMany();
});

after(async () => {
  await prisma.$disconnect();
});

test('1. Step 3C end-to-end: unresolved -> retry scheduled -> automatic retry fills same Post.id -> replay is idempotent', async () => {
  const source = await prisma.source.create({
    data: {
      name: 'EXIM Bank Careers',
      url: 'https://www.eximbankindia.in/careers',
    },
  });
  const post = await prisma.post.create({
    data: {
      sourceId: source.id,
      postName: 'Deputy Manager (Information Technology)',
      organization: 'EXIM Bank',
      applicationLastDate: null,
    },
  });

  const t0 = new Date('2026-10-01T10:00:00.000Z');
  const syncCalls: string[] = [];
  const revalCalls: string[] = [];

  // Attempt 1: temporary provider failure -> unresolved, Post untouched.
  const first = await runSelfFillAttemptForListing({
    prisma,
    now: t0,
    target: {
      postId: post.id,
      sourceId: source.id,
      issuer: 'EXIM Bank',
      advertisementNumber: IBPS_ADVT,
      trustedOfficialHosts: ['ibpsreg.ibps.in'],
      missingOrDisputedFields: ['applicationLastDate'],
    },
    adapters: {
      search: async () => {
        throw new Error('temporary 503');
      },
      fetchPage: async () => null,
      proposeFromOfficialSection: async () => null,
    },
    hooks: {
      enqueueSync: async (id) => {
        syncCalls.push(id);
        return true;
      },
      revalidateJob: async (id) => {
        revalCalls.push(id);
        return true;
      },
    },
  });

  assert.equal(first.status, 'retry_scheduled');
  assert.equal(first.wrotePost, false);
  assert.equal(first.reason, 'adapter_error_retryable');
  assert.ok(first.nextRetryAt && first.nextRetryAt > t0);
  assert.equal(syncCalls.length, 0);

  const afterFirst = await prisma.post.findUnique({ where: { id: post.id } });
  assert.equal(afterFirst?.applicationLastDate, null);

  // Attempt 2: automatic retry via actual entry point (no collector call!) finds official IBPS page.
  const t1 = new Date(first.nextRetryAt!.getTime() + 1_000);
  const retryResults = await runDeadlineSelfFillRetryEntryPoint({
    prisma,
    now: t1,
    adapters: {
      search: async () => [{ url: IBPS_PORTAL_URL }],
      fetchPage: async () => ({
        finalUrl: IBPS_PORTAL_URL,
        contentType: 'text/html',
        body: IBPS_HTML,
      }),
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        fullPostDesignation: 'Deputy Manager (Information Technology)',
        applicationLastDate: '2026-10-21',
        appliesToAllPostsInNotice: true,
        sourceUrl,
        pageOrSection,
        excerpt: 'Closure of registration of application | 21/10/2026',
      }),
    },
    hooks: {
      enqueueSync: async (id) => {
        syncCalls.push(id);
        return true;
      },
      revalidateJob: async (id) => {
        revalCalls.push(id);
        return true;
      },
    },
  });

  assert.equal(retryResults.length, 1);
  assert.equal(retryResults[0].status, 'applied');
  assert.equal(retryResults[0].wrotePost, true);
  assert.equal(retryResults[0].postId, post.id);
  assert.deepEqual(syncCalls, [source.id]);
  assert.deepEqual(revalCalls, [post.id]);

  // Verify through normal read path: same Post.id, updated deadline, no duplicate rows.
  const afterRetry = await prisma.post.findUnique({ where: { id: post.id } });
  assert.equal(
    afterRetry?.applicationLastDate?.toISOString().slice(0, 10),
    '2026-10-21',
  );
  const postCount = await prisma.post.count({ where: { sourceId: source.id } });
  assert.equal(postCount, 1);

  // Attempt 3: replay is idempotent — no extra write, no duplicate listing.
  const replay = await runSelfFillAttemptForListing({
    prisma,
    now: new Date(t1.getTime() + 60_000),
    target: {
      postId: post.id,
      sourceId: source.id,
      issuer: 'EXIM Bank',
      advertisementNumber: IBPS_ADVT,
      trustedOfficialHosts: ['ibpsreg.ibps.in'],
      missingOrDisputedFields: ['applicationLastDate'],
    },
    adapters: {
      search: async () => [{ url: IBPS_PORTAL_URL }],
      fetchPage: async () => ({
        finalUrl: IBPS_PORTAL_URL,
        contentType: 'text/html',
        body: IBPS_HTML,
      }),
      proposeFromOfficialSection: async () => null,
    },
  });

  assert.equal(replay.status, 'already_applied');
  assert.equal(replay.wrotePost, false);
  assert.equal(await prisma.post.count({ where: { sourceId: source.id } }), 1);
});

test('2. Step 3C race & stale checks: concurrent claim allows only one runner; stale evidence cannot overwrite newer deadline', async () => {
  const source = await prisma.source.create({
    data: {
      name: 'EXIM Bank Race Test',
      url: 'https://www.eximbankindia.in/careers-race',
    },
  });
  const postRace = await prisma.post.create({
    data: {
      sourceId: source.id,
      postName: 'Deputy Manager (Information Technology)',
      organization: 'EXIM Bank',
      applicationLastDate: null,
    },
  });

  const t0 = new Date('2026-10-02T10:00:00.000Z');
  // Seed a due retry record.
  const seeded = await runSelfFillAttemptForListing({
    prisma,
    now: t0,
    target: {
      postId: postRace.id,
      sourceId: source.id,
      issuer: 'EXIM Bank',
      advertisementNumber: IBPS_ADVT,
      trustedOfficialHosts: ['ibpsreg.ibps.in'],
      missingOrDisputedFields: ['applicationLastDate'],
    },
    adapters: {
      search: async () => [],
      fetchPage: async () => null,
      proposeFromOfficialSection: async () => null,
    },
  });
  assert.equal(seeded.status, 'retry_scheduled');

  const t1 = new Date(seeded.nextRetryAt!.getTime() + 1_000);
  const adapters = {
    search: async () => [{ url: IBPS_PORTAL_URL }],
    fetchPage: async () => ({
      finalUrl: IBPS_PORTAL_URL,
      contentType: 'text/html',
      body: IBPS_HTML,
    }),
    proposeFromOfficialSection: async ({
      sourceUrl,
      pageOrSection,
    }: {
      sourceUrl: string;
      pageOrSection: string;
    }) => ({
      issuingAuthority: 'EXIM Bank',
      advertisementNumber: IBPS_ADVT,
      fullPostDesignation: 'Deputy Manager (Information Technology)',
      applicationLastDate: '2026-10-21',
      appliesToAllPostsInNotice: true,
      sourceUrl,
      pageOrSection,
      excerpt: 'Closure of registration of application | 21/10/2026',
    }),
  };

  // Fire two concurrent runners at the exact same due record.
  const okHooks = {
    enqueueSync: async () => true,
    revalidateJob: async () => true,
  };
  const [r1, r2] = await Promise.all([
    runSelfFillAttemptForListing({
      prisma,
      now: t1,
      target: {
        postId: postRace.id,
        sourceId: source.id,
        issuer: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        trustedOfficialHosts: ['ibpsreg.ibps.in'],
        missingOrDisputedFields: ['applicationLastDate'],
      },
      adapters,
      hooks: okHooks,
    }),
    runSelfFillAttemptForListing({
      prisma,
      now: t1,
      target: {
        postId: postRace.id,
        sourceId: source.id,
        issuer: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        trustedOfficialHosts: ['ibpsreg.ibps.in'],
        missingOrDisputedFields: ['applicationLastDate'],
      },
      adapters,
      hooks: okHooks,
    }),
  ]);

  assert.equal([r1.wrotePost, r2.wrotePost].filter(Boolean).length, 1);
  const statuses = [r1.status, r2.status];
  assert.ok(statuses.includes('applied'));
  const nonWriterStatus = statuses.find((s) => s !== 'applied');
  assert.ok(
    nonWriterStatus === 'claim_conflict' ||
      nonWriterStatus === 'already_applied',
    `expected claim_conflict or already_applied, got ${nonWriterStatus}`,
  );

  // Stale-write guard: a listing already updated to a newer date (2026-12-31) cannot be overwritten by 2026-10-21.
  const postStale = await prisma.post.create({
    data: {
      sourceId: source.id,
      postName: 'Deputy Manager (Finance)',
      organization: 'EXIM Bank',
      applicationLastDate: new Date('2026-12-31T00:00:00.000Z'),
    },
  });

  const staleResult = await runSelfFillAttemptForListing({
    prisma,
    now: t1,
    target: {
      postId: postStale.id,
      sourceId: source.id,
      issuer: 'EXIM Bank',
      advertisementNumber: IBPS_ADVT,
      trustedOfficialHosts: ['ibpsreg.ibps.in'],
      missingOrDisputedFields: ['applicationLastDate'],
    },
    adapters: {
      ...adapters,
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        fullPostDesignation: 'Deputy Manager (Finance)',
        applicationLastDate: '2026-10-21',
        appliesToAllPostsInNotice: true,
        sourceUrl,
        pageOrSection,
        excerpt: 'Closure of registration of application | 21/10/2026',
      }),
    },
  });

  assert.equal(staleResult.wrotePost, false);
  const reloadedStale = await prisma.post.findUnique({
    where: { id: postStale.id },
  });
  assert.equal(
    reloadedStale?.applicationLastDate?.toISOString().slice(0, 10),
    '2026-12-31',
  );
});

test('3. Interrupted claim recovery: expired claiming lease is recovered by retry entry point', async () => {
  const source = await prisma.source.create({
    data: {
      name: 'EXIM Bank Interrupted Claim',
      url: 'https://www.eximbankindia.in/careers-claim',
    },
  });
  const post = await prisma.post.create({
    data: {
      sourceId: source.id,
      postName: 'Deputy Manager (Information Technology)',
      organization: 'EXIM Bank',
      applicationLastDate: null,
    },
  });

  const bundleId = buildSelfFillBundleId(post.id, ['applicationLastDate']);
  const expiredLease = new Date('2026-10-03T10:00:00.000Z');
  await prisma.automatedNoticeRecord.create({
    data: {
      bundleId,
      evidenceFingerprint: 'interrupted-claim-fp',
      extractionVersion: 'step-3c-v1',
      decision: 'retryable',
      publicationStatus: 'retryable',
      persistenceAllowed: false,
      reasonCodes: ['claiming', 'interrupted'],
      retryCount: 1,
      backoffSeconds: 300,
      nextRetryAt: expiredLease,
      noticeIdentity: {
        postId: post.id,
        sourceId: source.id,
        issuer: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        trustedOfficialHosts: ['ibpsreg.ibps.in'],
        missingOrDisputedFields: ['applicationLastDate'],
      },
      auditLineage: {},
      sourceId: source.id,
    },
  });

  const results = await runDeadlineSelfFillRetryEntryPoint({
    prisma,
    now: new Date('2026-10-03T10:05:00.000Z'),
    adapters: {
      search: async () => [{ url: IBPS_PORTAL_URL }],
      fetchPage: async () => ({
        finalUrl: IBPS_PORTAL_URL,
        contentType: 'text/html',
        body: IBPS_HTML,
      }),
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        fullPostDesignation: 'Deputy Manager (Information Technology)',
        applicationLastDate: '2026-10-21',
        appliesToAllPostsInNotice: true,
        sourceUrl,
        pageOrSection,
        excerpt: 'Closure of registration of application | 21/10/2026',
      }),
    },
    hooks: {
      enqueueSync: async () => true,
      revalidateJob: async () => true,
    },
  });

  assert.equal(results.length, 1);
  assert.equal(results[0].status, 'applied');
  assert.equal(results[0].postId, post.id);
  const reloaded = await prisma.post.findUnique({ where: { id: post.id } });
  assert.equal(
    reloaded?.applicationLastDate?.toISOString().slice(0, 10),
    '2026-10-21',
  );
});

test('4. Post-commit sync failure is retried without rewriting Post or calling lookup again', async () => {
  const source = await prisma.source.create({
    data: {
      name: 'EXIM Bank Sync Retry',
      url: 'https://www.eximbankindia.in/careers-sync-retry',
    },
  });
  const post = await prisma.post.create({
    data: {
      sourceId: source.id,
      postName: 'Deputy Manager (Information Technology)',
      organization: 'EXIM Bank',
      applicationLastDate: null,
    },
  });

  let lookupCalls = 0;
  const t0 = new Date('2026-10-04T10:00:00.000Z');
  const first = await runSelfFillAttemptForListing({
    prisma,
    now: t0,
    target: {
      postId: post.id,
      sourceId: source.id,
      issuer: 'EXIM Bank',
      advertisementNumber: IBPS_ADVT,
      trustedOfficialHosts: ['ibpsreg.ibps.in'],
      missingOrDisputedFields: ['applicationLastDate'],
    },
    adapters: {
      search: async () => {
        lookupCalls += 1;
        return [{ url: IBPS_PORTAL_URL }];
      },
      fetchPage: async () => ({
        finalUrl: IBPS_PORTAL_URL,
        contentType: 'text/html',
        body: IBPS_HTML,
      }),
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        fullPostDesignation: 'Deputy Manager (Information Technology)',
        applicationLastDate: '2026-10-21',
        appliesToAllPostsInNotice: true,
        sourceUrl,
        pageOrSection,
        excerpt: 'Closure of registration of application | 21/10/2026',
      }),
    },
    hooks: {
      enqueueSync: async () => false,
      revalidateJob: async () => true,
    },
  });

  assert.equal(first.status, 'sync_retry_scheduled');
  assert.equal(first.wrotePost, true);
  const callsAfterFirst = lookupCalls;
  assert.ok(callsAfterFirst >= 1);

  const retryResults = await runDeadlineSelfFillRetryEntryPoint({
    prisma,
    now: new Date(first.nextRetryAt!.getTime() + 1_000),
    adapters: {
      search: async () => {
        lookupCalls += 1;
        return [];
      },
      fetchPage: async () => null,
      proposeFromOfficialSection: async () => null,
    },
    hooks: {
      enqueueSync: async () => true,
      revalidateJob: async () => true,
    },
  });

  const postRetry = retryResults.find((r) => r.postId === post.id);
  assert.ok(postRetry);
  assert.equal(postRetry.status, 'sync_retried');
  assert.equal(postRetry.wrotePost, false);
  assert.equal(lookupCalls, callsAfterFirst);
});

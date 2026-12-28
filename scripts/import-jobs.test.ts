import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { createClient } from 'redis';
import { buildApp } from '../src/app.js';
import { validateImportItem } from '../src/lib/researched-jobs-validation.js';
import { runIdempotentBatchImport } from '../src/lib/researched-jobs-importer.js';
import { SYNC_STREAM_KEY } from '../src/lib/sync-queue.js';
import {
  applySyncEvent,
  parseStreamEvent,
  SYNC_GROUP_NAME,
} from '../src/worker/sync-worker.js';
import { authDatabase } from './helpers/auth-database.js';
import { RedisStreamTestServer } from './helpers/redis-stream-test-server.js';

const connection = process.env.TEST_DATABASE_URL;
const adminToken = 'fictional-import-jobs-credential-for-tests';

function makeBundle(
  index: number,
  overrides?: {
    sourceUrl?: string;
    sourceName?: string;
    postName?: string;
    vacancies?: number | null;
    payLevel?: string | null;
    applicationLastDate?: string | null;
    advertisementNumber?: string | null;
  },
) {
  return {
    source: {
      name: overrides?.sourceName ?? `Commission ${index}`,
      url:
        overrides?.sourceUrl ??
        `https://agency-${index}.gov.in/notices/advt-${index}`,
      officialSiteUrl: `https://agency-${index}.gov.in`,
    },
    researchDetails: {
      advertisementNumber:
        overrides?.advertisementNumber ?? `ADVT-${index}/2026`,
      officialPostedDate: '2026-11-01',
      locations: ['All India'],
      employmentType: 'Permanent',
      pay: {
        minimum_amount: 35400,
        maximum_amount: 112400,
        currency: 'INR',
        period: 'MONTH',
      },
    },
    posts: [
      {
        postName: overrides?.postName ?? `Assistant Engineer ${index}`,
        organization: overrides?.sourceName ?? `Commission ${index}`,
        vacancies:
          overrides && 'vacancies' in overrides
            ? overrides.vacancies
            : 10 + index,
        payLevel:
          overrides && 'payLevel' in overrides ? overrides.payLevel : 'Level-6',
        minAge: 21,
        maxAge: 30,
        applicationLastDate:
          overrides && 'applicationLastDate' in overrides
            ? overrides.applicationLastDate
            : '2026-12-31',
        educationRequired: 'Bachelor of Engineering',
        minEducationLevel: 'BACHELORS',
      },
    ],
  };
}

test('job import validates optional SEO metadata and preserves omitted fields', () => {
  const bundle = makeBundle(1);
  const item = {
    bundle,
    postIndex: 0,
    post: bundle.posts[0],
    bundleIndex: 0,
    itemIndex: 0,
  };
  const omitted = validateImportItem(item, false);
  assert.equal(omitted.seoTitle, undefined);
  assert.equal(omitted.departmentLogoPath, undefined);

  const validate = (metadata: Record<string, unknown>) =>
    validateImportItem({ ...item, post: { ...item.post, ...metadata } }, false);
  assert.equal(validate({ seoTitle: null }).seoTitle, null);
  assert.equal(validate({ departmentLogoPath: null }).departmentLogoPath, null);
  assert.equal(
    validate({ seoTitle: 'Assistant Engineer 2026' }).seoTitle,
    'Assistant Engineer 2026',
  );
  assert.equal(
    validate({ departmentLogoPath: '/job-logos/commission.png' })
      .departmentLogoPath,
    '/job-logos/commission.png',
  );
  assert.throws(() => validate({ seoTitle: ' ' }), /must contain text/);
  assert.equal(
    validate({ departmentLogoPath: 'https://example.com/logo.png' })
      .departmentLogoPath,
    'https://example.com/logo.png',
  );
  assert.throws(
    () => validate({ departmentLogoPath: 'http://example.com/logo.png' }),
    /reviewed image/,
  );
  assert.throws(
    () => validate({ departmentLogoPath: 'https://localhost./logo.png' }),
    /reviewed image/,
  );
  assert.throws(
    () => validate({ departmentLogoPath: '/job-logos/../test.png' }),
    /reviewed image/,
  );
});

await test('Stage 3: POST /api/admin/import-jobs enforces auth, idempotency key, and bounded payload shape', async (t) => {
  const unconfiguredApp = buildApp(undefined, { AUTH_ENABLED: 'false' });
  t.after(() => unconfiguredApp.close());
  const disabledRes = await unconfiguredApp.inject({
    method: 'POST',
    url: '/api/admin/import-jobs',
    payload: { bundles: [makeBundle(1)] },
  });
  assert.equal(disabledRes.statusCode, 503);

  const app = buildApp(undefined, {
    AUTH_ENABLED: 'false',
    INGEST_TOKEN: adminToken,
  });
  t.after(() => app.close());

  // Missing/wrong Bearer token -> 401
  const unauthRes = await app.inject({
    method: 'POST',
    url: '/api/admin/import-jobs',
    headers: { 'idempotency-key': 'key-unauth' },
    payload: { bundles: [makeBundle(1)] },
  });
  assert.equal(unauthRes.statusCode, 401);
  assert.equal(unauthRes.headers['cache-control'], 'no-store');

  // Missing or invalid Idempotency-Key -> 400
  const missingKeyRes = await app.inject({
    method: 'POST',
    url: '/api/admin/import-jobs',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { bundles: [makeBundle(1)] },
  });
  assert.equal(missingKeyRes.statusCode, 400);

  const badKeyRes = await app.inject({
    method: 'POST',
    url: '/api/admin/import-jobs',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'idempotency-key': 'invalid key with spaces',
    },
    payload: { bundles: [makeBundle(1)] },
  });
  assert.equal(badKeyRes.statusCode, 400);

  // Empty bundles -> 400
  const emptyRes = await app.inject({
    method: 'POST',
    url: '/api/admin/import-jobs',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'idempotency-key': 'key-empty',
    },
    payload: { bundles: [] },
  });
  assert.equal(emptyRes.statusCode, 400);

  // Oversized batch (> 500 items) -> 400
  const hugeBundles = Array.from({ length: 501 }, (_, i) => makeBundle(i));
  const hugeRes = await app.inject({
    method: 'POST',
    url: '/api/admin/import-jobs',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'idempotency-key': 'key-too-large',
    },
    payload: { bundles: hugeBundles },
  });
  assert.equal(hugeRes.statusCode, 400);
});

await test(
  'Stage 3: 50-item batch with 1 invalid job saves 49 jobs, identifies failure, and preserves identity on cross-import updates',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    const app = buildApp(
      undefined,
      { AUTH_ENABLED: 'false', INGEST_TOKEN: adminToken },
      undefined,
      undefined,
      undefined,
      { database },
    );
    t.after(() => app.close());

    const bundles = Array.from({ length: 50 }, (_, i) =>
      i === 17
        ? makeBundle(i, {
            sourceUrl: 'https://www.sarkariresult.com/bad-aggregator/',
          })
        : makeBundle(i),
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `batch-50-${randomUUID()}`,
      },
      payload: { bundles },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json<{
      replayed: boolean;
      totalItems: number;
      succeeded: number;
      failed: number;
      items: Array<{
        itemIndex: number;
        status: string;
        action?: string;
        postId?: string;
        sourceId?: string;
        errorCode?: string;
        error?: string;
      }>;
    }>();

    assert.equal(body.replayed, false);
    assert.equal(body.totalItems, 50);
    assert.equal(body.succeeded, 49);
    assert.equal(body.failed, 1);

    const failedItem = body.items[17];
    assert.equal(failedItem.itemIndex, 17);
    assert.equal(failedItem.status, 'FAILED');
    assert.equal(failedItem.errorCode, 'blocked_aggregator_url');
    assert.match(failedItem.error ?? '', /aggregator/i);

    assert.equal(await database.post.count(), 49);
    assert.equal(
      await database.syncOutbox.count({ where: { status: 'PENDING' } }),
      49,
    );

    // Cross-import update using a NEW key and URL variant (http + www + utm_source)
    // preserves the exact Post.id and updates fields.
    const originalItem0 = body.items[0];
    assert.ok(originalItem0.postId && originalItem0.sourceId);

    const updateRes = await app.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `batch-update-${randomUUID()}`,
      },
      payload: {
        bundles: [
          makeBundle(0, {
            sourceUrl:
              'http://www.agency-0.gov.in/notices/advt-0/?utm_source=cron',
            vacancies: 99,
            payLevel: 'Level-8',
          }),
          // Also submit a corrected replacement for item 17 using a new key.
          makeBundle(17),
        ],
      },
    });
    assert.equal(updateRes.statusCode, 200);
    const updateBody = updateRes.json<{
      succeeded: number;
      failed: number;
      items: Array<{ action?: string; postId?: string; sourceId?: string }>;
    }>();
    assert.equal(updateBody.succeeded, 2);
    assert.equal(updateBody.failed, 0);
    assert.equal(updateBody.items[0].action, 'updated');
    assert.equal(updateBody.items[0].postId, originalItem0.postId);
    assert.equal(updateBody.items[0].sourceId, originalItem0.sourceId);
    assert.equal(updateBody.items[1].action, 'created');

    assert.equal(await database.post.count(), 50);
    const updatedPost0 = await database.post.findUniqueOrThrow({
      where: { id: originalItem0.postId },
    });
    assert.equal(updatedPost0.vacancies, 99);
    assert.equal(updatedPost0.payLevel, 'Level-8');
  },
);

await test(
  'Stage 4: timeout replay, 409 conflict on payload mismatch, partial completion resume, and concurrent same-key requests',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    const app = buildApp(
      undefined,
      { AUTH_ENABLED: 'false', INGEST_TOKEN: adminToken },
      undefined,
      undefined,
      undefined,
      { database },
    );
    t.after(() => app.close());

    // 1. Timeout after commit + replay + 409 conflict
    const key1 = `idem-replay-${randomUUID()}`;
    const payload1 = { bundles: [makeBundle(101), makeBundle(102)] };

    const first = await app.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': key1,
      },
      payload: payload1,
    });
    assert.equal(first.statusCode, 200);
    const firstBody = first.json<{
      replayed: boolean;
      succeeded: number;
      items: unknown[];
    }>();
    assert.equal(firstBody.replayed, false);
    assert.equal(firstBody.succeeded, 2);

    const replay = await app.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': key1,
      },
      payload: payload1,
    });
    assert.equal(replay.statusCode, 200);
    const replayBody = replay.json<{
      replayed: boolean;
      succeeded: number;
      items: unknown[];
    }>();
    assert.equal(replayBody.replayed, true);
    assert.deepEqual(replayBody.items, firstBody.items);
    assert.equal(await database.post.count(), 2);
    assert.equal(await database.syncOutbox.count(), 2);

    // Same key + different payload -> 409 Conflict
    const conflict = await app.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': key1,
      },
      payload: {
        bundles: [makeBundle(101, { vacancies: 999 }), makeBundle(102)],
      },
    });
    assert.equal(conflict.statusCode, 409);
    assert.equal(await database.post.count(), 2);

    // 2. Partial completion -> simulate failure after item 2, then resume with same key
    const keyPartial = `idem-partial-${randomUUID()}`;
    const partialPayload = {
      bundles: Array.from({ length: 5 }, (_, i) => makeBundle(200 + i)),
    };

    await assert.rejects(
      runIdempotentBatchImport({
        idempotencyKey: keyPartial,
        body: partialPayload,
        database,
        env: {},
        afterItemCommit: async (idx) => {
          if (idx === 2) throw new Error('simulated mid-batch crash');
        },
      }),
      /simulated mid-batch crash/,
    );

    assert.equal(await database.post.count(), 2 + 3);
    assert.equal(await database.syncOutbox.count(), 2 + 3);

    const resumed = await runIdempotentBatchImport({
      idempotencyKey: keyPartial,
      body: partialPayload,
      database,
      env: {},
    });
    assert.equal(resumed.replayed, true);
    assert.equal(resumed.totalItems, 5);
    assert.equal(resumed.succeeded, 5);
    assert.equal(await database.post.count(), 2 + 5);
    assert.equal(await database.syncOutbox.count(), 2 + 5);

    // 3. Concurrent requests with the same key and payload -> no duplicates
    const keyConcurrent = `idem-concurrent-${randomUUID()}`;
    const concurrentPayload = {
      bundles: Array.from({ length: 6 }, (_, i) => makeBundle(300 + i)),
    };

    const [c1, c2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/admin/import-jobs',
        headers: {
          authorization: `Bearer ${adminToken}`,
          'idempotency-key': keyConcurrent,
        },
        payload: concurrentPayload,
      }),
      app.inject({
        method: 'POST',
        url: '/api/admin/import-jobs',
        headers: {
          authorization: `Bearer ${adminToken}`,
          'idempotency-key': keyConcurrent,
        },
        payload: concurrentPayload,
      }),
    ]);

    assert.equal(c1.statusCode, 200);
    assert.equal(c2.statusCode, 200);
    const c1Body = c1.json<{ succeeded: number; items: unknown[] }>();
    const c2Body = c2.json<{ succeeded: number; items: unknown[] }>();
    assert.equal(c1Body.succeeded, 6);
    assert.equal(c2Body.succeeded, 6);
    assert.deepEqual(c1Body.items, c2Body.items);
    assert.equal(await database.post.count(), 2 + 5 + 6);
    assert.equal(await database.syncOutbox.count(), 2 + 5 + 6);
  },
);

await test(
  'Stage 5 & Acceptance: 2,000-job bounded HTTP import during Redis outage -> HTTP retry recovery -> slave-db sync -> replay -> safe key retry',
  { skip: !connection },
  async (t) => {
    const { database: masterDb } = await authDatabase(t, connection!);
    const { database: slaveDb } = await authDatabase(t, connection!);

    const redisServer = new RedisStreamTestServer();
    await redisServer.start();
    t.after(() => redisServer.stop());
    const liveRedisUrl = redisServer.url;

    // 1. Import 2,000 jobs in 10 bounded batches of 200 while Redis is down.
    const downApp = buildApp(
      undefined,
      {
        AUTH_ENABLED: 'false',
        INGEST_TOKEN: adminToken,
        SYNC_REDIS_URL: 'redis://127.0.0.1:1',
      },
      undefined,
      undefined,
      undefined,
      { database: masterDb },
    );
    t.after(() => downApp.close());

    const firstChunkKey = `accept-2k-chunk-0-${randomUUID()}`;
    const firstChunkPayload = {
      bundles: Array.from({ length: 200 }, (_, i) => makeBundle(5000 + i)),
    };

    let firstChunkPost0Id = '';
    for (let chunk = 0; chunk < 10; chunk += 1) {
      const key =
        chunk === 0
          ? firstChunkKey
          : `accept-2k-chunk-${chunk}-${randomUUID()}`;
      const payload =
        chunk === 0
          ? firstChunkPayload
          : {
              bundles: Array.from({ length: 200 }, (_, i) =>
                makeBundle(5000 + chunk * 200 + i),
              ),
            };
      const res = await downApp.inject({
        method: 'POST',
        url: '/api/admin/import-jobs',
        headers: {
          authorization: `Bearer ${adminToken}`,
          'idempotency-key': key,
        },
        payload,
      });
      assert.equal(res.statusCode, 200);
      const body = res.json<{
        succeeded: number;
        failed: number;
        items: Array<{ postId?: string }>;
      }>();
      assert.equal(body.succeeded, 200);
      assert.equal(body.failed, 0);
      if (chunk === 0) firstChunkPost0Id = body.items[0].postId!;
    }

    assert.equal(await masterDb.post.count(), 2000);
    assert.equal(
      await masterDb.syncOutbox.count({ where: { status: 'PENDING' } }),
      2000,
    );

    // 2. Restore Redis and recover all 2,000 pending outbox entries over HTTP retry.
    const recoveredApp = buildApp(
      undefined,
      {
        AUTH_ENABLED: 'false',
        INGEST_TOKEN: adminToken,
        SYNC_REDIS_URL: liveRedisUrl,
      },
      undefined,
      undefined,
      undefined,
      { database: masterDb },
    );
    t.after(() => recoveredApp.close());

    let remaining = 2000;
    let retryCalls = 0;
    while (remaining > 0) {
      retryCalls += 1;
      assert.ok(retryCalls <= 10, 'Too many retry iterations');
      const retryRes = await recoveredApp.inject({
        method: 'POST',
        url: '/api/admin/sync/retry',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { limit: 500 },
      });
      assert.equal(retryRes.statusCode, 200);
      const retryBody = retryRes.json<{
        synced: boolean;
        remainingPending: number;
      }>();
      assert.equal(retryBody.synced, true);
      remaining = retryBody.remainingPending;
    }
    assert.equal(
      await masterDb.syncOutbox.count({ where: { status: 'PENDING' } }),
      0,
    );
    assert.equal(redisServer.getStreamEntries(SYNC_STREAM_KEY).length, 2000);

    // 3. Apply all stream events to slaveDb using the sync-worker consumer path.
    const redis = createClient({ url: liveRedisUrl });
    redis.on('error', () => {});
    await redis.connect();
    t.after(() => redis.destroy());
    await redis.xGroupCreate(SYNC_STREAM_KEY, SYNC_GROUP_NAME, '0', {
      MKSTREAM: true,
    });

    let syncedEvents = 0;
    while (syncedEvents < 2000) {
      const readRes = (await redis.xReadGroup(
        SYNC_GROUP_NAME,
        'accept-worker',
        { key: SYNC_STREAM_KEY, id: '>' },
        { COUNT: 250 },
      )) as Array<{
        messages: Array<{ id: string; message: Record<string, string> }>;
      }> | null;
      if (!readRes || readRes[0].messages.length === 0) break;
      for (const msg of readRes[0].messages) {
        const event = parseStreamEvent(msg.message);
        assert.ok(event);
        await applySyncEvent(event, masterDb, slaveDb, {});
        await redis.xAck(SYNC_STREAM_KEY, SYNC_GROUP_NAME, msg.id);
        syncedEvents += 1;
      }
    }
    assert.equal(syncedEvents, 2000);
    assert.equal(await slaveDb.post.count(), 2000);

    // 4. Update job 0 with a new key, sync, then replay its SOURCE event -> 1 row with latest data.
    const updateRes = await recoveredApp.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `accept-update-${randomUUID()}`,
      },
      payload: {
        bundles: [makeBundle(5000, { vacancies: 777, payLevel: 'Level-12' })],
      },
    });
    assert.equal(updateRes.statusCode, 200);
    const updatedSourceId = updateRes.json<{
      items: Array<{ sourceId: string; postId: string }>;
    }>().items[0].sourceId;
    assert.equal(
      updateRes.json<{ items: Array<{ postId: string }> }>().items[0].postId,
      firstChunkPost0Id,
    );

    // Replay the SOURCE event twice onto slaveDb.
    await applySyncEvent(
      { entityType: 'SOURCE', entityId: updatedSourceId },
      masterDb,
      slaveDb,
      {},
    );
    await applySyncEvent(
      { entityType: 'SOURCE', entityId: updatedSourceId },
      masterDb,
      slaveDb,
      {},
    );

    assert.equal(await slaveDb.post.count(), 2000);
    const slavePost0 = await slaveDb.post.findMany({
      where: { sourceId: updatedSourceId },
    });
    assert.equal(slavePost0.length, 1);
    assert.equal(slavePost0[0].id, firstChunkPost0Id);
    assert.equal(slavePost0[0].vacancies, 777);
    assert.equal(slavePost0[0].payLevel, 'Level-12');

    // 5. Retry original HTTP import with same Idempotency-Key -> zero duplicate jobs.
    const replayRes = await recoveredApp.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': firstChunkKey,
      },
      payload: firstChunkPayload,
    });
    assert.equal(replayRes.statusCode, 200);
    assert.equal(replayRes.json<{ replayed: boolean }>().replayed, true);
    assert.equal(await masterDb.post.count(), 2000);
    assert.equal(await slaveDb.post.count(), 2000);
  },
);

await test(
  'Notice identity: multi-post AFCAT notice shares one Source, preserves branch/course details, keeps advt conflict, and isolates invalid deadlines on replay',
  { skip: !connection },
  async (t) => {
    const makeAfcatPayload = (badDeadlineIndex?: number) => [
      {
        source: {
          name: 'Indian Air Force (IAF)',
          url: 'https://afcat.edcil.co.in/',
          notificationPdfUrl:
            'https://careerairforce.gov.in/sites/default/files/2026-11/Notification-for-AFCAT-2027.pdf',
          officialSiteUrl: 'https://careerairforce.gov.in/',
          applyUrl: 'https://afcat.edcil.co.in/',
          officialJobPublicationDate: '2026-11-11',
        },
        posts: [
          {
            postName:
              'AFCAT 01/2027 - Flying Branch (Course No. 223/28F/SSC/M&W & NCC Special Entry)',
            organization: 'Indian Air Force (IAF)',
            vacancies: 36,
            officialPostedDate: '2026-11-11',
            applicationLastDate:
              badDeadlineIndex === 0 ? 'not-a-date' : '2026-12-11',
            educationRequired: 'Graduation with 10+2 Physics & Maths',
            reviewedDetails: {
              advertisement_number:
                'AFCAT 01/2027 (Courses Commencing January 2028)',
              application_last_date:
                badDeadlineIndex === 0 ? 'not-a-date' : '2026-12-11',
            },
          },
          {
            postName:
              'AFCAT 01/2027 - Ground Duty (Technical) Branch: AE (Electronics) & AE (Mechanical)',
            organization: 'Indian Air Force (IAF)',
            vacancies: 140,
            officialPostedDate: '2026-11-11',
            applicationLastDate:
              badDeadlineIndex === 1 ? 'not-a-date' : '2026-12-11',
            educationRequired: 'BE/B.Tech in notified engineering disciplines',
            reviewedDetails: {
              advertisement_number:
                'AFCAT 01/2027 (Courses 222/28T/PC/112AEC/M&W & 222/28T/SSC/112AEC/M&W)',
              application_last_date:
                badDeadlineIndex === 1 ? 'not-a-date' : '2026-12-11',
            },
          },
          {
            postName:
              'AFCAT 01/2027 - Ground Duty (Non-Technical) Branch: Admin, Logistics & Accounts',
            organization: 'Indian Air Force (IAF)',
            vacancies: 108,
            officialPostedDate: '2026-11-11',
            applicationLastDate:
              badDeadlineIndex === 2 ? 'not-a-date' : '2026-12-11',
            educationRequired: 'Graduation in any discipline',
            reviewedDetails: {
              advertisement_number:
                'AFCAT 01/2027 (Courses 222/28G/PC/M&W & 222/28G/SSC/M&W)',
              application_last_date:
                badDeadlineIndex === 2 ? 'not-a-date' : '2026-12-11',
            },
          },
        ],
      },
    ];

    // 1. Original 3-branch AFCAT notice -> 1 Source, 3 distinct Posts, 0 failures.
    const { database: db1 } = await authDatabase(t, connection!);
    const app1 = buildApp(
      undefined,
      { AUTH_ENABLED: 'false', INGEST_TOKEN: adminToken },
      undefined,
      undefined,
      undefined,
      { database: db1 },
    );
    t.after(() => app1.close());

    const res1 = await app1.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `afcat-ok-${randomUUID()}`,
      },
      payload: makeAfcatPayload(),
    });
    assert.equal(res1.statusCode, 200);
    const body1 = res1.json<{
      succeeded: number;
      failed: number;
      items: Array<{
        status: string;
        sourceId?: string;
        postId?: string;
      }>;
    }>();
    assert.equal(body1.succeeded, 3);
    assert.equal(body1.failed, 0);
    assert.equal(await db1.source.count(), 1);
    assert.equal(await db1.post.count(), 3);
    const sourceIds = new Set(body1.items.map((item) => item.sourceId));
    const postIds = new Set(body1.items.map((item) => item.postId));
    assert.equal(sourceIds.size, 1);
    assert.equal(postIds.size, 3);

    const savedPosts = await db1.post.findMany({ orderBy: { id: 'asc' } });
    const savedAdvts = savedPosts
      .map(
        (p) =>
          (p.reviewedDetails as Record<string, unknown>).advertisement_number,
      )
      .sort();
    assert.deepEqual(savedAdvts, [
      'AFCAT 01/2027 (Courses 222/28G/PC/M&W & 222/28G/SSC/M&W)',
      'AFCAT 01/2027 (Courses 222/28T/PC/112AEC/M&W & 222/28T/SSC/112AEC/M&W)',
      'AFCAT 01/2027 (Courses Commencing January 2028)',
    ]);

    // Genuinely different advertisement number on the same PDF URL still conflicts.
    const conflictRes = await app1.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `afcat-conflict-${randomUUID()}`,
      },
      payload: [
        {
          source: {
            name: 'Indian Air Force (IAF)',
            url: 'https://afcat.edcil.co.in/',
            notificationPdfUrl:
              'https://careerairforce.gov.in/sites/default/files/2026-11/Notification-for-AFCAT-2027.pdf',
            officialSiteUrl: 'https://careerairforce.gov.in/',
          },
          posts: [
            {
              postName: 'AFCAT 02/2027 - Flying Branch',
              vacancies: 40,
              applicationLastDate: '2027-06-30',
              reviewedDetails: {
                advertisement_number: 'AFCAT 02/2027 (Courses July 2028)',
              },
            },
          ],
        },
      ],
    });
    assert.equal(conflictRes.statusCode, 200);
    const conflictBody = conflictRes.json<{
      succeeded: number;
      failed: number;
      items: Array<{ errorCode?: string; error?: string }>;
    }>();
    assert.equal(conflictBody.succeeded, 0);
    assert.equal(conflictBody.failed, 1);
    assert.equal(conflictBody.items[0].errorCode, 'unresolved_source_identity');
    assert.match(
      conflictBody.items[0].error ?? '',
      /conflicting_advt_on_same_pdf/,
    );

    // 2. Fresh DB + one invalid deadline ("not-a-date") -> 1 Source, 2 Posts, 1 failure.
    const { database: db2 } = await authDatabase(t, connection!);
    const app2 = buildApp(
      undefined,
      { AUTH_ENABLED: 'false', INGEST_TOKEN: adminToken },
      undefined,
      undefined,
      undefined,
      { database: db2 },
    );
    t.after(() => app2.close());

    const invalidPayload = makeAfcatPayload(1);
    const invalidKey = `afcat-invalid-${randomUUID()}`;
    const res2 = await app2.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': invalidKey,
      },
      payload: invalidPayload,
    });
    assert.equal(res2.statusCode, 200);
    const body2 = res2.json<{
      batchId: string;
      replayed: boolean;
      succeeded: number;
      failed: number;
      items: Array<{ status: string; errorCode?: string; error?: string }>;
    }>();
    assert.equal(body2.replayed, false);
    assert.equal(body2.succeeded, 2);
    assert.equal(body2.failed, 1);
    assert.equal(body2.items[1].status, 'FAILED');
    assert.equal(body2.items[1].errorCode, 'invalid_application_last_date');
    assert.equal(await db2.source.count(), 1);
    assert.equal(await db2.post.count(), 2);
    assert.equal(await db2.syncOutbox.count(), 2);

    // 3. Replay with the exact same key and payload -> same batchId/items, replayed: true, unchanged counts.
    const res3 = await app2.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': invalidKey,
      },
      payload: invalidPayload,
    });
    assert.equal(res3.statusCode, 200);
    const body3 = res3.json<{
      batchId: string;
      replayed: boolean;
      items: unknown[];
    }>();
    assert.equal(body3.batchId, body2.batchId);
    assert.equal(body3.replayed, true);
    assert.deepEqual(body3.items, body2.items);
    assert.equal(await db2.source.count(), 1);
    assert.equal(await db2.post.count(), 2);
    assert.equal(await db2.syncOutbox.count(), 2);
  },
);

const execFileAsync = promisify(execFile);

await test(
  'M2 examKey: validates, normalizes via slugifySegment, preserves existing Post.examKey on omitted/null/empty updates, enforces 409 on payload mismatch, and replicates to slaveDb',
  { skip: !connection },
  async (t) => {
    const { database: masterDb } = await authDatabase(t, connection!);
    const { database: slaveDb } = await authDatabase(t, connection!);
    const app = buildApp(
      undefined,
      { AUTH_ENABLED: 'false', INGEST_TOKEN: adminToken },
      undefined,
      undefined,
      undefined,
      { database: masterDb },
    );
    t.after(() => app.close());

    const b1 = makeBundle(901, {
      sourceUrl: 'https://upsc.gov.in/nda-1-2026',
      sourceName: 'UPSC',
      postName: 'NDA & NA (I) 2026',
    });
    (b1.posts[0] as Record<string, unknown>).examKey = '  UPSC NDA & NA  ';

    const b2 = makeBundle(902, {
      sourceUrl: 'https://ssc.gov.in/cgl-2026',
      sourceName: 'SSC',
      postName: 'SSC CGL 2026',
    });

    const badType = makeBundle(903);
    (badType.posts[0] as Record<string, unknown>).examKey = 123;

    const badPunct = makeBundle(904);
    (badPunct.posts[0] as Record<string, unknown>).examKey = '---';

    const firstKey = `examkey-create-${randomUUID()}`;
    const firstPayload = { bundles: [b1, b2, badType, badPunct] };
    const res1 = await app.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': firstKey,
      },
      payload: firstPayload,
    });
    assert.equal(res1.statusCode, 200);
    const body1 = res1.json<{
      succeeded: number;
      failed: number;
      items: Array<{
        status: string;
        sourceId?: string;
        postId?: string;
        errorCode?: string;
      }>;
    }>();
    assert.equal(body1.succeeded, 2);
    assert.equal(body1.failed, 2);
    assert.equal(body1.items[2].errorCode, 'invalid_exam_key');
    assert.equal(body1.items[3].errorCode, 'invalid_exam_key');

    const post1Id = body1.items[0].postId!;
    const source1Id = body1.items[0].sourceId!;
    const post2Id = body1.items[1].postId!;
    const saved1 = await masterDb.post.findUniqueOrThrow({
      where: { id: post1Id },
    });
    const saved2 = await masterDb.post.findUniqueOrThrow({
      where: { id: post2Id },
    });
    assert.equal(saved1.examKey, 'upsc-nda-na');
    assert.equal(saved2.examKey, null);

    // Changing only examKey under same Idempotency-Key -> 409 Conflict.
    const conflictBundle = makeBundle(901, {
      sourceUrl: 'https://upsc.gov.in/nda-1-2026',
      sourceName: 'UPSC',
      postName: 'NDA & NA (I) 2026',
    });
    (conflictBundle.posts[0] as Record<string, unknown>).examKey = 'upsc-cds';
    const conflictRes = await app.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': firstKey,
      },
      payload: { bundles: [conflictBundle, b2, badType, badPunct] },
    });
    assert.equal(conflictRes.statusCode, 409);

    // Partial updates omitting / null / "" examKey MUST preserve existing Post.examKey.
    for (const variant of [undefined, null, '   ']) {
      const patchBundle = makeBundle(901, {
        sourceUrl: 'https://upsc.gov.in/nda-1-2026',
        sourceName: 'UPSC',
        postName: 'NDA & NA (I) 2026',
        vacancies: 420,
      });
      if (variant !== undefined) {
        (patchBundle.posts[0] as Record<string, unknown>).examKey = variant;
      }
      const patchRes = await app.inject({
        method: 'POST',
        url: '/api/admin/import-jobs',
        headers: {
          authorization: `Bearer ${adminToken}`,
          'idempotency-key': `examkey-preserve-${randomUUID()}`,
        },
        payload: { bundles: [patchBundle] },
      });
      assert.equal(patchRes.statusCode, 200);
      const afterPatch = await masterDb.post.findUniqueOrThrow({
        where: { id: post1Id },
      });
      assert.equal(afterPatch.examKey, 'upsc-nda-na');
      assert.equal(afterPatch.vacancies, 420);
    }

    // Replicating SOURCE to slaveDb copies Post.examKey and advances ExamPaperCacheRevision.
    const revBefore = await slaveDb.examPaperCacheRevision.findUniqueOrThrow({
      where: { singleton: true },
    });
    await applySyncEvent(
      { entityType: 'SOURCE', entityId: source1Id },
      masterDb,
      slaveDb,
      {},
    );
    const slavePost1 = await slaveDb.post.findUniqueOrThrow({
      where: { id: post1Id },
    });
    assert.equal(slavePost1.examKey, 'upsc-nda-na');
    const revAfter = await slaveDb.examPaperCacheRevision.findUniqueOrThrow({
      where: { singleton: true },
    });
    assert.notEqual(revAfter.revision, revBefore.revision);

    // Providing a new valid examKey updates Post.examKey.
    const updateExamKeyBundle = makeBundle(901, {
      sourceUrl: 'https://upsc.gov.in/nda-1-2026',
      sourceName: 'UPSC',
      postName: 'NDA & NA (I) 2026',
    });
    (updateExamKeyBundle.posts[0] as Record<string, unknown>).examKey =
      'UPSC NDA';
    const updateKeyRes = await app.inject({
      method: 'POST',
      url: '/api/admin/import-jobs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `examkey-update-${randomUUID()}`,
      },
      payload: { bundles: [updateExamKeyBundle] },
    });
    assert.equal(updateKeyRes.statusCode, 200);
    const afterUpdate = await masterDb.post.findUniqueOrThrow({
      where: { id: post1Id },
    });
    assert.equal(afterUpdate.examKey, 'upsc-nda');
  },
);

await test(
  'M2 CLI: import-researched-jobs.mjs persists normalized examKey and preserves it on partial updates in both --http and direct DB modes',
  { skip: !connection },
  async (t) => {
    const { database: httpDb } = await authDatabase(t, connection!);
    const app = buildApp(
      undefined,
      { AUTH_ENABLED: 'false', INGEST_TOKEN: adminToken },
      undefined,
      undefined,
      undefined,
      { database: httpDb },
    );
    t.after(() => app.close());
    const baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });

    const dir = await mkdtemp(join(tmpdir(), 'aptus-cli-examkey-'));
    t.after(() => rm(dir, { recursive: true, force: true }));

    // 1. --http create + partial update omitting examKey.
    const httpCreateFile = join(dir, 'http-create.json');
    const httpBundle = makeBundle(950, {
      sourceUrl: 'https://jkssb.nic.in/driver-2026',
      sourceName: 'JKSSB',
      postName: 'Driver Grade-II',
    });
    (httpBundle.posts[0] as Record<string, unknown>).examKey = 'JKSSB Driver';
    await writeFile(httpCreateFile, JSON.stringify([httpBundle]), 'utf8');

    await execFileAsync(
      'node',
      [
        '--import',
        'tsx',
        'scripts/import-researched-jobs.mjs',
        httpCreateFile,
        '--http',
        baseUrl,
      ],
      {
        env: {
          ...process.env,
          DOTENV_CONFIG_PATH: '/dev/null',
          INGEST_TOKEN: adminToken,
        },
      },
    );
    const httpCreated = await httpDb.post.findFirstOrThrow({
      where: { postName: 'Driver Grade-II' },
    });
    assert.equal(httpCreated.examKey, 'jkssb-driver');

    const httpUpdateFile = join(dir, 'http-update.json');
    const httpPatchBundle = makeBundle(950, {
      sourceUrl: 'https://jkssb.nic.in/driver-2026',
      sourceName: 'JKSSB',
      postName: 'Driver Grade-II',
      vacancies: 75,
    });
    await writeFile(httpUpdateFile, JSON.stringify([httpPatchBundle]), 'utf8');

    await execFileAsync(
      'node',
      [
        '--import',
        'tsx',
        'scripts/import-researched-jobs.mjs',
        httpUpdateFile,
        '--http',
        baseUrl,
      ],
      {
        env: {
          ...process.env,
          DOTENV_CONFIG_PATH: '/dev/null',
          INGEST_TOKEN: adminToken,
        },
      },
    );
    const httpAfterUpdate = await httpDb.post.findUniqueOrThrow({
      where: { id: httpCreated.id },
    });
    assert.equal(httpAfterUpdate.examKey, 'jkssb-driver');
    assert.equal(httpAfterUpdate.vacancies, 75);

    // 2. Direct DB mode create + partial update with null examKey.
    const { database: directDb, client: directClient } = await authDatabase(
      t,
      connection!,
    );
    const schemaResult = await directClient.query<{ schema: string }>(
      'SELECT current_schema() AS schema',
    );
    const schemaName = schemaResult.rows[0].schema;
    const directConnUrl = new URL(connection!);
    directConnUrl.searchParams.set('schema', schemaName);

    const directCreateFile = join(dir, 'direct-create.json');
    const directBundle = makeBundle(951, {
      sourceUrl: 'https://ssc.gov.in/chsl-2026',
      sourceName: 'SSC',
      postName: 'Lower Division Clerk',
    });
    (directBundle.posts[0] as Record<string, unknown>).examKey = 'SSC CHSL';
    await writeFile(directCreateFile, JSON.stringify([directBundle]), 'utf8');

    await execFileAsync(
      'node',
      [
        '--import',
        'tsx',
        'scripts/import-researched-jobs.mjs',
        directCreateFile,
      ],
      {
        env: {
          ...process.env,
          DOTENV_CONFIG_PATH: '/dev/null',
          DATABASE_URL: directConnUrl.toString(),
          SYNC_REDIS_URL: '',
          JOBS_REDIS_URL: '',
        },
      },
    );
    const directCreated = await directDb.post.findFirstOrThrow({
      where: { postName: 'Lower Division Clerk' },
    });
    assert.equal(directCreated.examKey, 'ssc-chsl');

    const directUpdateFile = join(dir, 'direct-update.json');
    const directPatchBundle = makeBundle(951, {
      sourceUrl: 'https://ssc.gov.in/chsl-2026',
      sourceName: 'SSC',
      postName: 'Lower Division Clerk',
      vacancies: null,
    });
    (directPatchBundle.posts[0] as Record<string, unknown>).examKey = null;
    await writeFile(
      directUpdateFile,
      JSON.stringify([directPatchBundle]),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '--import',
        'tsx',
        'scripts/import-researched-jobs.mjs',
        directUpdateFile,
      ],
      {
        env: {
          ...process.env,
          DOTENV_CONFIG_PATH: '/dev/null',
          DATABASE_URL: directConnUrl.toString(),
          SYNC_REDIS_URL: '',
          JOBS_REDIS_URL: '',
        },
      },
    );
    const directAfterUpdate = await directDb.post.findUniqueOrThrow({
      where: { id: directCreated.id },
    });
    assert.equal(directAfterUpdate.examKey, 'ssc-chsl');
  },
);

await test(
  'targetSlug and targetPostId bypass ambiguous notice matching to patch an existing job directly',
  { skip: !connection },
  async (t) => {
    const { database: db } = await authDatabase(t, connection!);

    // Seed two distinct sources under the same board + advertisement number
    const sourceA = await db.source.create({
      data: {
        name: 'DSSSB',
        url: 'https://dsssb.delhi.gov.in/advt-06-2026-je',
        officialSiteUrl: 'https://dsssb.delhi.gov.in/',
      },
    });
    const sourceB = await db.source.create({
      data: {
        name: 'DSSSB',
        url: 'https://dsssb.delhi.gov.in/advt-06-2026-mts',
        officialSiteUrl: 'https://dsssb.delhi.gov.in/',
      },
    });
    await db.post.create({
      data: {
        sourceId: sourceA.id,
        postName: 'DSSSB JE Electrical (809/26)',
        slug: 'dsssb-je-electrical-2026-testa',
        reviewedDetails: { advertisement_number: 'Advt. No. 06/2026' },
      },
    });
    const mtsPost = await db.post.create({
      data: {
        sourceId: sourceB.id,
        postName: 'DSSSB MTS (810/26)',
        slug: 'dsssb-mts-2026-testb',
        minAge: null,
        maxAge: null,
        seoTitle: 'Saved SEO title',
        departmentLogoPath: '/job-logos/dsssb.png',
        reviewedDetails: {
          advertisement_number: 'Advt. No. 06/2026',
          fee_rules: null,
        },
      },
    });

    const patchResult = await runIdempotentBatchImport({
      idempotencyKey: `target-slug-patch-${randomUUID()}`,
      database: db,
      env: {},
      body: {
        bundles: [
          {
            source: {
              name: 'DSSSB',
              url: 'https://dsssb.delhi.gov.in/',
            },
            posts: [
              {
                targetSlug: mtsPost.slug,
                postName: mtsPost.postName,
                examKey: 'dsssb-mts-810-26',
                seoTitle: 'DSSSB MTS Recruitment 2026',
                minAge: 18,
                maxAge: 27,
                reviewedDetails: {
                  fee_rules: [
                    {
                      categories: ['General', 'OBC', 'EWS'],
                      amount: 100,
                      currency: 'INR',
                    },
                  ],
                },
              },
              {
                targetSlug: 'does-not-exist-2026-zzzz',
                postName: 'Missing Target',
                minAge: 20,
              },
            ],
          },
        ],
      },
    });

    assert.equal(patchResult.succeeded, 1);
    assert.equal(patchResult.failed, 1);
    assert.equal(patchResult.items[0].status, 'SUCCEEDED');
    assert.equal(patchResult.items[0].action, 'updated');
    assert.equal(patchResult.items[0].postId, mtsPost.id);
    assert.equal(patchResult.items[1].status, 'FAILED');
    assert.equal(patchResult.items[1].errorCode, 'target_not_found');

    const updated = await db.post.findUniqueOrThrow({
      where: { id: mtsPost.id },
    });
    assert.equal(updated.slug, mtsPost.slug);
    assert.equal(updated.examKey, 'dsssb-mts-810-26');
    assert.equal(updated.seoTitle, 'DSSSB MTS Recruitment 2026');
    assert.equal(updated.departmentLogoPath, '/job-logos/dsssb.png');
    assert.equal(updated.minAge, 18);
    assert.equal(updated.maxAge, 27);
    const rd = updated.reviewedDetails as Record<string, unknown>;
    assert.ok(Array.isArray(rd.fee_rules) && rd.fee_rules.length === 1);
  },
);

test(
  'recruitments on one apprenticeships page stay apart and repeat safely',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    const page = 'https://listing.gov.in/apprenticeships';
    const send = async (name: string, advertisementNumber: string | null) => {
      const result = await runIdempotentBatchImport({
        idempotencyKey: `listing-${randomUUID()}`,
        body: {
          bundles: [
            {
              source: { name, url: page },
              researchDetails: { advertisementNumber },
              posts: [{ postName: 'Technician', vacancies: 3 }],
            },
          ],
        },
        database,
        env: {},
      });
      assert.equal(result.succeeded, 1, JSON.stringify(result.items));
    };

    await send('Oil Board (OB)', null);
    await send('Oil Board', 'JR/02/2026-27');
    await send('Oil Board', 'JR/02/2026-27');
    await send('Oil Board', 'JR/03/2026-27');

    assert.equal(await database.source.count(), 3);
    assert.equal(await database.post.count(), 3);
  },
);

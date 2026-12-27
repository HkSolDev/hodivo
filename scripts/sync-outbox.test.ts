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
import { runSelfFillAttemptForListing } from '../src/lib/official-source-self-fill-service.js';
import {
  publishPendingSourceOutbox,
  recordSourceSyncOutbox,
} from '../src/lib/sync-outbox.js';
import {
  publishConfirmedSyncEvents,
  SYNC_STREAM_KEY,
} from '../src/lib/sync-queue.js';
import { ingestAutonomousNotice } from '../src/routes/autonomous-ingest.js';
import {
  applySyncEvent,
  parseStreamEvent,
  SYNC_GROUP_NAME,
} from '../src/worker/sync-worker.js';
import { generateAutonomousPayloadFromPython } from '../tests/autonomous-notice-fixture.js';
import { authDatabase } from './helpers/auth-database.js';
import { RedisStreamTestServer } from './helpers/redis-stream-test-server.js';

const connection = process.env.TEST_DATABASE_URL;
const adminToken = 'fictional-admin-sync-credential-for-tests';

await test(
  'Stage 1: accepted job write commits pending SyncOutbox row atomically and preserves Post ID on update without Redis',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    const uniqueSuffix = randomUUID();
    const firstPayload = generateAutonomousPayloadFromPython({
      decision: 'accepted',
      vacancies: 120,
      payLevel: null,
    });
    const bundleId = `outbox-stage1-${uniqueSuffix}`;
    const envelope = firstPayload.draftEnvelope as Record<string, unknown>;
    envelope.bundle_id = bundleId;
    envelope.source_url = `https://example.invalid/stage1-${uniqueSuffix}`;
    firstPayload.bundleId = bundleId;
    firstPayload.sourceUrl = envelope.source_url;

    const first = await ingestAutonomousNotice(firstPayload, database, {});
    assert.equal(first.decision, 'accepted');
    assert.equal(first.post_ids.length, 1);

    const source = await database.source.findUniqueOrThrow({
      where: { url: String(envelope.source_url) },
    });
    const outboxAfterFirst = await database.syncOutbox.findMany({
      where: { entityType: 'SOURCE', entityId: source.id },
      orderBy: { createdAt: 'asc' },
    });
    assert.equal(outboxAfterFirst.length, 1);
    assert.equal(outboxAfterFirst[0].status, 'PENDING');
    assert.equal(outboxAfterFirst[0].sentAt, null);

    // Stronger update preserves the exact Post.id and appends a new PENDING outbox row.
    const updatePayload = generateAutonomousPayloadFromPython({
      decision: 'accepted',
      vacancies: 150,
      payLevel: 'Level-10',
    });
    const updateEnvelope = updatePayload.draftEnvelope as Record<
      string,
      unknown
    >;
    updateEnvelope.bundle_id = bundleId;
    updateEnvelope.source_url = envelope.source_url;
    updatePayload.bundleId = bundleId;
    updatePayload.sourceUrl = envelope.source_url;

    const second = await ingestAutonomousNotice(updatePayload, database, {});
    assert.deepEqual(second.post_ids, first.post_ids);

    const outboxAfterSecond = await database.syncOutbox.findMany({
      where: { entityType: 'SOURCE', entityId: source.id },
      orderBy: { createdAt: 'asc' },
    });
    assert.equal(outboxAfterSecond.length, 2);
    assert.ok(outboxAfterSecond.every((row) => row.status === 'PENDING'));
  },
);

await test(
  'Stage 1: transaction failure rolls back both job write and SyncOutbox record',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    const sourceUrl = `https://example.invalid/rollback-${randomUUID()}`;

    await assert.rejects(
      database.$transaction(async (tx) => {
        const source = await tx.source.create({
          data: { url: sourceUrl, name: 'Rollback Fixture' },
        });
        await tx.post.create({
          data: {
            sourceId: source.id,
            postName: 'Rollback Engineer',
          },
        });
        await recordSourceSyncOutbox(tx, source.id);
        throw new Error('simulated failure after outbox insert');
      }),
      /simulated failure/,
    );

    assert.equal(await database.source.count({ where: { url: sourceUrl } }), 0);
    assert.equal(await database.post.count(), 0);
    assert.equal(await database.syncOutbox.count(), 0);
  },
);

await test('Stage 2: POST /api/admin/sync/retry enforces auth and validates limit', async (t) => {
  const app = buildApp(undefined, {
    AUTH_ENABLED: 'false',
    INGEST_TOKEN: adminToken,
  });
  t.after(() => app.close());

  const unauth = await app.inject({
    method: 'POST',
    url: '/api/admin/sync/retry',
  });
  assert.equal(unauth.statusCode, 401);
  assert.equal(unauth.headers['cache-control'], 'no-store');

  for (const badPayload of [
    { limit: 0 },
    { limit: 501 },
    { limit: '10' },
    { limit: 1.5 },
  ]) {
    const bad = await app.inject({
      method: 'POST',
      url: '/api/admin/sync/retry',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: badPayload,
    });
    assert.equal(bad.statusCode, 400);
  }
});

await test(
  'Stage 2: concurrent edit retains its own PENDING outbox row when an earlier batch finishes XADD',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    const source = await database.source.create({
      data: {
        url: `https://example.invalid/concurrent-${randomUUID()}`,
        name: 'Concurrent Source',
      },
    });
    const firstOutbox = await recordSourceSyncOutbox(database, source.id);

    let concurrentOutboxId = '';
    const result = await publishPendingSourceOutbox({
      database,
      env: {},
      publishEvents: async (events) => {
        // Simulate a concurrent write committing while XADD is in flight.
        const concurrent = await recordSourceSyncOutbox(database, source.id);
        concurrentOutboxId = concurrent.id;
        return new Set(events.map((e) => `${e.entityType}:${e.entityId}`));
      },
    });

    assert.equal(result.synced, true);
    assert.equal(result.selected, 1);
    assert.equal(result.markedSent, 1);
    assert.equal(result.remainingPending, 1);

    const rows = await database.syncOutbox.findMany({
      where: { entityId: source.id },
      orderBy: { createdAt: 'asc' },
    });
    assert.equal(rows.length, 2);
    const firstRow = rows.find((r) => r.id === firstOutbox.id)!;
    const secondRow = rows.find((r) => r.id === concurrentOutboxId)!;
    assert.equal(firstRow.status, 'SENT');
    assert.ok(firstRow.sentAt instanceof Date);
    assert.equal(secondRow.status, 'PENDING');
    assert.equal(secondRow.sentAt, null);
  },
);

await test(
  'Stage 2: outage, uncertain XADD, HTTP retry recovery, worker sync to slave DB, and replay idempotency',
  { skip: !connection },
  async (t) => {
    const { database: masterDb } = await authDatabase(t, connection!);
    const { database: slaveDb } = await authDatabase(t, connection!);

    const redisServer = new RedisStreamTestServer();
    await redisServer.start();
    t.after(() => redisServer.stop());
    const redisUrl = redisServer.url;

    // 1. Simulate Redis outage: write succeeds in masterDb and leaves outbox PENDING.
    const uniqueSuffix = randomUUID();
    const payload = generateAutonomousPayloadFromPython({
      decision: 'accepted',
      vacancies: 120,
      payLevel: null,
    });
    const bundleId = `outbox-stage2-${uniqueSuffix}`;
    const envelope = payload.draftEnvelope as Record<string, unknown>;
    envelope.bundle_id = bundleId;
    envelope.source_url = `https://example.invalid/stage2-${uniqueSuffix}`;
    payload.bundleId = bundleId;
    payload.sourceUrl = envelope.source_url;

    const downEnv: NodeJS.ProcessEnv = {
      AUTH_ENABLED: 'false',
      INGEST_TOKEN: adminToken,
      SYNC_REDIS_URL: 'redis://127.0.0.1:1',
    };

    const firstIngest = await ingestAutonomousNotice(
      payload,
      masterDb,
      downEnv,
    );
    assert.equal(firstIngest.post_ids.length, 1);
    const postId = firstIngest.post_ids[0];
    const source = await masterDb.source.findUniqueOrThrow({
      where: { url: String(envelope.source_url) },
    });

    // Add a second PENDING outbox entry for the same source to test grouping.
    await recordSourceSyncOutbox(masterDb, source.id);
    assert.equal(
      await masterDb.syncOutbox.count({ where: { status: 'PENDING' } }),
      2,
    );

    const downApp = buildApp(
      undefined,
      downEnv,
      undefined,
      undefined,
      undefined,
      { database: masterDb },
    );
    t.after(() => downApp.close());

    const outageRetry = await downApp.inject({
      method: 'POST',
      url: '/api/admin/sync/retry',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(outageRetry.statusCode, 503);
    const outageBody = outageRetry.json<{
      synced: boolean;
      markedSent: number;
      remainingPending: number;
    }>();
    assert.equal(outageBody.synced, false);
    assert.equal(outageBody.markedSent, 0);
    assert.equal(outageBody.remainingPending, 2);

    // 2. Simulate uncertain Redis XADD (connection drops mid-EXEC): must stay PENDING.
    redisServer.dropOnExec = true;
    const uncertainEnv: NodeJS.ProcessEnv = {
      AUTH_ENABLED: 'false',
      INGEST_TOKEN: adminToken,
      SYNC_REDIS_URL: redisUrl,
    };
    const uncertainApp = buildApp(
      undefined,
      uncertainEnv,
      undefined,
      undefined,
      undefined,
      { database: masterDb },
    );
    t.after(() => uncertainApp.close());

    const uncertainRetry = await uncertainApp.inject({
      method: 'POST',
      url: '/api/admin/sync/retry',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(uncertainRetry.statusCode, 503);
    assert.equal(
      await masterDb.syncOutbox.count({ where: { status: 'PENDING' } }),
      2,
    );
    assert.equal(redisServer.getStreamEntries(SYNC_STREAM_KEY).length, 0);

    // 3. Restore Redis and recover over authenticated HTTP retry endpoint.
    redisServer.dropOnExec = false;
    const recoveredRetry = await uncertainApp.inject({
      method: 'POST',
      url: '/api/admin/sync/retry',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { limit: 100 },
    });
    assert.equal(recoveredRetry.statusCode, 200);
    const recoveredBody = recoveredRetry.json<{
      status: string;
      synced: boolean;
      selected: number;
      distinctSources: number;
      markedSent: number;
      remainingPending: number;
    }>();
    assert.equal(recoveredBody.status, 'sent_to_redis');
    assert.equal(recoveredBody.synced, true);
    assert.equal(recoveredBody.selected, 2);
    assert.equal(recoveredBody.distinctSources, 1);
    assert.equal(recoveredBody.markedSent, 2);
    assert.equal(recoveredBody.remainingPending, 0);

    // Stream received one grouped SOURCE event on hodivo:sync:v1.
    const streamEntries = redisServer.getStreamEntries(SYNC_STREAM_KEY);
    assert.equal(streamEntries.length, 1);
    assert.deepEqual(streamEntries[0].message, {
      entityType: 'SOURCE',
      entityId: source.id,
    });
    assert.equal(await slaveDb.post.count(), 0); // Sent to Redis != applied to slave DB yet.

    // 4. Worker consumes hodivo:sync:v1 and applies to slaveDb.
    const redis = createClient({ url: redisUrl });
    redis.on('error', () => {});
    await redis.connect();
    t.after(() => redis.destroy());
    await redis.xGroupCreate(SYNC_STREAM_KEY, SYNC_GROUP_NAME, '0', {
      MKSTREAM: true,
    });
    const readRes = (await redis.xReadGroup(
      SYNC_GROUP_NAME,
      'test-worker',
      { key: SYNC_STREAM_KEY, id: '>' },
      { COUNT: 10 },
    )) as Array<{
      messages: Array<{ id: string; message: Record<string, string> }>;
    }> | null;
    assert.ok(readRes && readRes[0]?.messages.length === 1);
    const streamMsg = readRes[0].messages[0];
    const parsedEvent = parseStreamEvent(streamMsg.message);
    assert.ok(parsedEvent);
    await applySyncEvent(parsedEvent, masterDb, slaveDb, {});
    await redis.xAck(SYNC_STREAM_KEY, SYNC_GROUP_NAME, streamMsg.id);

    const slavePostsAfterSync = await slaveDb.post.findMany();
    assert.equal(slavePostsAfterSync.length, 1);
    assert.equal(slavePostsAfterSync[0].id, postId);
    assert.equal(slavePostsAfterSync[0].vacancies, 120);

    // 5. Update the job in masterDb, then replay the SOURCE event -> slaveDb keeps 1 row with latest data.
    await masterDb.post.update({
      where: { id: postId },
      data: { vacancies: 99, payLevel: 'Level-11' },
    });
    const confirmedReplay = await publishConfirmedSyncEvents(
      [parsedEvent],
      uncertainEnv,
    );
    assert.equal(confirmedReplay.size, 1);
    await applySyncEvent(parsedEvent, masterDb, slaveDb, {});

    const slavePostsAfterReplay = await slaveDb.post.findMany();
    assert.equal(slavePostsAfterReplay.length, 1);
    assert.equal(slavePostsAfterReplay[0].id, postId);
    assert.equal(slavePostsAfterReplay[0].vacancies, 99);
    assert.equal(slavePostsAfterReplay[0].payLevel, 'Level-11');
  },
);

await test(
  'Stage 5: daily self-fill edit writes SyncOutbox in the same transaction',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    const source = await database.source.create({
      data: {
        name: 'EXIM Bank Self-Fill Outbox',
        url: `https://www.eximbankindia.in/careers-${randomUUID()}`,
      },
    });
    const post = await database.post.create({
      data: {
        sourceId: source.id,
        postName: 'Deputy Manager (Information Technology)',
        organization: 'EXIM Bank',
        applicationLastDate: null,
      },
    });

    const portalUrl = 'https://ibpsreg.ibps.in/iebsrdaug26/';
    const advt = 'HRM/DM/SRD/2026-27/04';
    const result = await runSelfFillAttemptForListing({
      prisma: database,
      now: new Date('2026-10-01T10:00:00.000Z'),
      target: {
        postId: post.id,
        sourceId: source.id,
        issuer: 'EXIM Bank',
        advertisementNumber: advt,
        trustedOfficialHosts: ['ibpsreg.ibps.in'],
        missingOrDisputedFields: ['applicationLastDate'],
      },
      adapters: {
        search: async () => [{ url: portalUrl }],
        fetchPage: async () => ({
          finalUrl: portalUrl,
          contentType: 'text/html',
          body: `<html><body><h1>EXIM Bank Recruitment — Advt. No. ${advt}</h1><table><tr><th>Event</th><th>Date</th></tr><tr><td>Closure of registration of application</td><td>21/10/2026</td></tr></table></body></html>`,
        }),
        proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
          issuingAuthority: 'EXIM Bank',
          advertisementNumber: advt,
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

    assert.equal(result.status, 'sync_retry_scheduled');
    assert.equal(result.wrotePost, true);

    const outboxRows = await database.syncOutbox.findMany({
      where: { entityType: 'SOURCE', entityId: source.id },
    });
    assert.equal(outboxRows.length, 1);
    assert.equal(outboxRows[0].status, 'PENDING');
  },
);

const execFileAsync = promisify(execFile);

await test(
  'Stage 5: import-researched-jobs.mjs --http sends bounded batches over authenticated HTTP',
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

    const baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
    const dir = await mkdtemp(join(tmpdir(), 'aptus-cli-http-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const file = join(dir, 'jobs.json');
    const bundles = Array.from({ length: 5 }, (_, i) => ({
      source: {
        name: `CLI Agency ${i}`,
        url: `https://cli-agency-${i}.gov.in/advt-${i}`,
      },
      posts: [
        {
          postName: `CLI Officer ${i}`,
          vacancies: 5 + i,
          applicationLastDate: '2026-12-31',
          educationRequired: 'Graduate',
          // One label the server refuses must cost the breakdown, not the job.
          ...(i === 0 && {
            reviewedDetails: {
              category_wise_vacancies: [
                { category: 'PwD (Third Attempt)', count: 1 },
              ],
            },
          }),
        },
      ],
    }));
    await writeFile(file, JSON.stringify(bundles), 'utf8');

    const { stdout } = await execFileAsync(
      'node',
      [
        '--import',
        'tsx',
        'scripts/import-researched-jobs.mjs',
        file,
        '--http',
        baseUrl,
        '--batch-size',
        '2',
        '--drop-bad-categories',
      ],
      {
        env: {
          ...process.env,
          DOTENV_CONFIG_PATH: '/dev/null',
          INGEST_TOKEN: adminToken,
        },
      },
    );

    assert.match(stdout, /Batch 1: succeeded=2 failed=0/);
    assert.match(stdout, /Batch 2: succeeded=2 failed=0/);
    assert.match(stdout, /Batch 3: succeeded=1 failed=0/);
    assert.match(stdout, /HTTP import complete: succeeded=5, failed=0/);
    assert.equal(await database.post.count(), 5);
    assert.equal(await database.syncOutbox.count(), 5);
  },
);

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createClient } from 'redis';
import { Prisma, type PrismaClient } from '../generated/prisma/index.js';
import { buildApp } from '../src/app.js';
import {
  notifyPapersRevalidated,
  parsePaperRevalidationQuery,
} from '../src/lib/notify-jobs-revalidation.js';
import {
  publishPendingOutbox,
  recordExamPaperSyncOutbox,
  recordSourceSyncOutbox,
} from '../src/lib/sync-outbox.js';
import {
  examPaperSyncEvent,
  publishConfirmedSyncEvents,
  sourceSyncEvent,
  SYNC_STREAM_KEY,
} from '../src/lib/sync-queue.js';
import {
  applySyncEvent,
  parseStreamEvent,
  runBackfill,
  SYNC_GROUP_NAME,
  syncExamPaper,
} from '../src/worker/sync-worker.js';
import { authDatabase } from './helpers/auth-database.js';
import { RedisStreamTestServer } from './helpers/redis-stream-test-server.js';

const connection = process.env.TEST_DATABASE_URL;
const adminToken = 'fictional-admin-sync-paper-credential-test';

test('examPaperSyncEvent creates EXAM_PAPER events and publishConfirmedSyncEvents keeps SOURCE and EXAM_PAPER distinct', async () => {
  assert.deepEqual(examPaperSyncEvent('ep1'), {
    entityType: 'EXAM_PAPER',
    entityId: 'ep1',
  });

  const redisServer = new RedisStreamTestServer();
  await redisServer.start();
  try {
    const confirmed = await publishConfirmedSyncEvents(
      [
        examPaperSyncEvent('ep1'),
        examPaperSyncEvent('ep1'),
        sourceSyncEvent('ep1'),
      ],
      { SYNC_REDIS_URL: redisServer.url },
    );
    assert.deepEqual(confirmed, new Set(['EXAM_PAPER:ep1', 'SOURCE:ep1']));
    const entries = redisServer.getStreamEntries(SYNC_STREAM_KEY);
    assert.equal(entries.length, 2);
    assert.deepEqual(
      entries.map((entry) => entry.message),
      [
        { entityType: 'EXAM_PAPER', entityId: 'ep1' },
        { entityType: 'SOURCE', entityId: 'ep1' },
      ],
    );
  } finally {
    await redisServer.stop();
  }
});

test('parseStreamEvent accepts EXAM_PAPER, trims ID, rejects blank ID, and applySyncEvent rejects master === slave', async () => {
  assert.deepEqual(
    parseStreamEvent({ entityType: 'EXAM_PAPER', entityId: ' ep-1 ' }),
    { entityType: 'EXAM_PAPER', entityId: 'ep-1' },
  );
  assert.equal(
    parseStreamEvent({ entityType: 'EXAM_PAPER', entityId: '   ' }),
    null,
  );

  const client = {} as PrismaClient;
  await assert.rejects(
    () =>
      applySyncEvent(
        { entityType: 'EXAM_PAPER', entityId: 'ep-1' },
        client,
        client,
        {},
      ),
    /SLAVE_DATABASE_URL must differ/,
  );
});

test('syncExamPaper maps previewQuestions null to Prisma.DbNull, clears conflicting (examKey, slug), and returns deleted metadata when missing', async () => {
  const calls: string[] = [];
  let lastUpsertCreatePreview: unknown = 'unset';

  const makeFakeSlave = (
    existingForDelete: {
      examKey: string;
      slug: string;
    } | null,
  ) => {
    const tx = {
      examPaper: {
        findUnique: async () => existingForDelete,
        deleteMany: async (args: {
          where: {
            id?: string | { not?: string };
            examKey?: string;
            slug?: string;
          };
        }) => {
          calls.push(`examPaper.deleteMany:${JSON.stringify(args.where)}`);
          return { count: 1 };
        },
        upsert: async (args: {
          where: { id: string };
          create: { previewQuestions: unknown };
          update: { previewQuestions: unknown };
        }) => {
          lastUpsertCreatePreview = args.create.previewQuestions;
          calls.push(`examPaper.upsert:${args.where.id}`);
          return {};
        },
      },
    };
    return {
      ...tx,
      $transaction: async (fn: (client: typeof tx) => Promise<unknown>) =>
        fn(tx),
    } as unknown as PrismaClient;
  };

  const basePaper = {
    id: 'ep-1',
    examKey: 'upsc-nda',
    slug: '2026-nda-1-maths',
    examName: 'UPSC NDA & NA',
    title: 'NDA & NA (I) 2026 Mathematics',
    year: 2026,
    stageOrPaper: 'Paper-I',
    language: 'English',
    questionCount: 120,
    durationMinutes: 150,
    maxMarks: 300,
    questionPaperR2Url: 'https://files.hodivo.app/papers/nda-2026-maths.pdf',
    questionPaperOfficialUrl: 'https://upsc.gov.in/nda-2026-maths.pdf',
    questionPaperHash: 'a'.repeat(64),
    questionPaperSizeBytes: 123456,
    answerKeyR2Url: null,
    answerKeyOfficialUrl: null,
    answerKeyHash: null,
    answerKeySizeBytes: null,
    answerKeyStatus: 'NONE',
    previewQuestions: null,
    autoCheckEnabled: true,
    isPublished: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const masterWithNullPreview = {
    examPaper: { findUnique: async () => basePaper },
  } as unknown as PrismaClient;
  const resNull = await syncExamPaper(
    'ep-1',
    masterWithNullPreview,
    makeFakeSlave(null),
  );
  assert.deepEqual(resNull, {
    deleted: false,
    examKey: 'upsc-nda',
    slug: '2026-nda-1-maths',
  });
  assert.equal(lastUpsertCreatePreview, Prisma.DbNull);
  assert.deepEqual(calls, [
    'examPaper.deleteMany:{"examKey":"upsc-nda","slug":"2026-nda-1-maths","id":{"not":"ep-1"}}',
    'examPaper.upsert:ep-1',
  ]);

  calls.length = 0;
  const populated = ['Question 1: Find the derivative of sin(x).'];
  const masterWithPreview = {
    examPaper: {
      findUnique: async () => ({ ...basePaper, previewQuestions: populated }),
    },
  } as unknown as PrismaClient;
  await syncExamPaper('ep-1', masterWithPreview, makeFakeSlave(null));
  assert.deepEqual(lastUpsertCreatePreview, populated);

  calls.length = 0;
  const masterMissing = {
    examPaper: { findUnique: async () => null },
  } as unknown as PrismaClient;
  const resDeleted = await syncExamPaper(
    'ep-1',
    masterMissing,
    makeFakeSlave({ examKey: 'upsc-nda', slug: '2026-nda-1-maths' }),
  );
  assert.deepEqual(resDeleted, {
    deleted: true,
    examKey: 'upsc-nda',
    slug: '2026-nda-1-maths',
  });
  assert.deepEqual(calls, ['examPaper.deleteMany:{"id":"ep-1"}']);
});

test('applySyncEvent for EXAM_PAPER notifies linked jobs (id + slug) and papers revalidation, and parsePaperRevalidationQuery validates scope=papers', async (t) => {
  const receivedUrls: string[] = [];
  const server = createServer((req, res) => {
    receivedUrls.push(req.url ?? '');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const addr = server.address() as { port: number };
  const revalidateUrl = `http://127.0.0.1:${addr.port}/api/revalidate-jobs`;

  const ok = await notifyPapersRevalidated(
    { FRONTEND_REVALIDATE_URL: revalidateUrl, INGEST_TOKEN: adminToken },
    { examKey: 'upsc-nda', slug: '2026-nda-1-maths' },
  );
  assert.equal(ok, true);
  assert.equal(
    receivedUrls.at(-1),
    '/api/revalidate-jobs?scope=papers&examKey=upsc-nda&paperSlug=2026-nda-1-maths',
  );

  assert.deepEqual(
    parsePaperRevalidationQuery(
      new URLSearchParams('scope=papers&examKey=upsc-nda&paperSlug=2026-nda-1'),
    ),
    [
      '/papers',
      '/papers/upsc-nda',
      '/papers/upsc-nda/2026-nda-1',
      '/sitemap.xml',
    ],
  );
  assert.deepEqual(
    parsePaperRevalidationQuery(new URLSearchParams('scope=papers')),
    ['/papers', '/sitemap.xml'],
  );
  for (const bad of [
    'scope=bad',
    'scope=papers&paperSlug=only',
    'scope=papers&examKey=../bad',
    'scope=papers&jobId=j1',
    'scope=papers&examKey=upsc-nda&extra=1',
  ]) {
    assert.equal(parsePaperRevalidationQuery(new URLSearchParams(bad)), null);
  }

  receivedUrls.length = 0;
  const master = {
    examPaper: {
      findUnique: async () => ({
        id: 'ep-notify',
        examKey: 'upsc-nda',
        slug: '2026-nda-1-maths',
        examName: 'UPSC NDA',
        title: 'NDA 2026 Maths',
        year: 2026,
        stageOrPaper: null,
        language: null,
        questionCount: null,
        durationMinutes: null,
        maxMarks: null,
        questionPaperR2Url: null,
        questionPaperOfficialUrl: null,
        questionPaperHash: null,
        questionPaperSizeBytes: null,
        answerKeyR2Url: null,
        answerKeyOfficialUrl: null,
        answerKeyHash: null,
        answerKeySizeBytes: null,
        answerKeyStatus: 'NONE',
        previewQuestions: null,
        autoCheckEnabled: true,
        isPublished: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    },
  } as unknown as PrismaClient;

  const tx = {
    examPaper: {
      deleteMany: async () => ({ count: 0 }),
      upsert: async () => ({}),
    },
  };
  const slave = {
    ...tx,
    post: {
      findMany: async () => [
        { id: 'job-1', slug: 'upsc-nda-2026-job1' },
        { id: 'job-2', slug: null },
      ],
    },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  await applySyncEvent(
    { entityType: 'EXAM_PAPER', entityId: 'ep-notify' },
    master,
    slave,
    { FRONTEND_REVALIDATE_URL: revalidateUrl, INGEST_TOKEN: adminToken },
  );

  assert.ok(receivedUrls.includes('/api/revalidate-jobs?jobId=job-1'));
  assert.ok(
    receivedUrls.includes('/api/revalidate-jobs?jobId=upsc-nda-2026-job1'),
  );
  assert.ok(receivedUrls.includes('/api/revalidate-jobs?jobId=job-2'));
  assert.ok(
    receivedUrls.includes(
      '/api/revalidate-jobs?scope=papers&examKey=upsc-nda&paperSlug=2026-nda-1-maths',
    ),
  );
});

await test(
  'recordExamPaperSyncOutbox commits atomically with ExamPaper and rolls back on transaction error',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);

    const created = await database.$transaction(async (tx) => {
      const paper = await tx.examPaper.create({
        data: {
          examKey: 'upsc-nda',
          slug: `2026-nda-atomic-${randomUUID().slice(0, 8)}`,
          examName: 'UPSC NDA & NA',
          title: 'NDA Atomic Test Paper',
          year: 2026,
        },
      });
      await recordExamPaperSyncOutbox(tx, paper.id);
      return paper;
    });

    const outboxRows = await database.syncOutbox.findMany({
      where: { entityType: 'EXAM_PAPER', entityId: created.id },
    });
    assert.equal(outboxRows.length, 1);
    assert.equal(outboxRows[0].status, 'PENDING');

    await assert.rejects(
      database.$transaction(async (tx) => {
        const paper = await tx.examPaper.create({
          data: {
            examKey: 'upsc-nda',
            slug: 'rollback-paper',
            examName: 'UPSC NDA & NA',
            title: 'Rollback Paper',
            year: 2026,
          },
        });
        await recordExamPaperSyncOutbox(tx, paper.id);
        throw new Error('simulated rollback');
      }),
      /simulated rollback/,
    );

    assert.equal(
      await database.examPaper.count({ where: { slug: 'rollback-paper' } }),
      0,
    );
    assert.equal(await database.syncOutbox.count(), 1);
  },
);

await test(
  'Mixed SOURCE + EXAM_PAPER sync-retry outage, dropOnExec recovery, partial confirmation, worker apply, JSON flips, deletion, and ExamPaperCacheRevision',
  { skip: !connection },
  async (t) => {
    const { database: masterDb } = await authDatabase(t, connection!);
    const { database: slaveDb } = await authDatabase(t, connection!);

    const redisServer = new RedisStreamTestServer();
    await redisServer.start();
    t.after(() => redisServer.stop());
    const redisUrl = redisServer.url;

    const revBefore = await slaveDb.examPaperCacheRevision.findUnique({
      where: { singleton: true },
    });

    const source = await masterDb.source.create({
      data: {
        name: 'UPSC',
        url: `https://upsc.gov.in/notice-${randomUUID()}`,
      },
    });
    const post = await masterDb.post.create({
      data: {
        sourceId: source.id,
        postName: 'NDA & NA Examination (I) 2026',
        slug: 'nda-na-exam-1-2026',
        examKey: 'upsc-nda',
        publishedAt: new Date(),
      },
    });
    const paperA = await masterDb.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2026-nda-1-mathematics',
        examName: 'UPSC NDA & NA',
        title: 'NDA (I) 2026 Mathematics',
        year: 2026,
        previewQuestions: Prisma.DbNull,
      },
    });
    const paperB = await masterDb.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2026-nda-1-gat',
        examName: 'UPSC NDA & NA',
        title: 'NDA (I) 2026 GAT',
        year: 2026,
        previewQuestions: ['Question 1: Which river flows through Ladakh?'],
      },
    });

    await recordSourceSyncOutbox(masterDb, source.id);
    await recordSourceSyncOutbox(masterDb, source.id);
    await recordExamPaperSyncOutbox(masterDb, paperA.id);
    await recordExamPaperSyncOutbox(masterDb, paperA.id);
    await recordExamPaperSyncOutbox(masterDb, paperB.id);

    // 1. Redis unreachable -> 503, 5 remain PENDING.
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
    const downRes = await downApp.inject({
      method: 'POST',
      url: '/api/admin/sync/retry',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(downRes.statusCode, 503);
    assert.equal(
      downRes.json<{ remainingPending: number }>().remainingPending,
      5,
    );

    // 2. dropOnExec -> 503, 5 remain PENDING, stream empty.
    redisServer.dropOnExec = true;
    const retryApp = buildApp(
      undefined,
      {
        AUTH_ENABLED: 'false',
        INGEST_TOKEN: adminToken,
        SYNC_REDIS_URL: redisUrl,
      },
      undefined,
      undefined,
      undefined,
      { database: masterDb },
    );
    t.after(() => retryApp.close());
    const dropRes = await retryApp.inject({
      method: 'POST',
      url: '/api/admin/sync/retry',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(dropRes.statusCode, 503);
    assert.equal(redisServer.getStreamEntries(SYNC_STREAM_KEY).length, 0);
    assert.equal(
      await masterDb.syncOutbox.count({ where: { status: 'PENDING' } }),
      5,
    );

    // 3. Restored Redis -> 200 with mixed entity metrics.
    redisServer.dropOnExec = false;
    const okRes = await retryApp.inject({
      method: 'POST',
      url: '/api/admin/sync/retry',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { limit: 100 },
    });
    assert.equal(okRes.statusCode, 200);
    const okBody = okRes.json<{
      synced: boolean;
      selected: number;
      distinctEntities: number;
      distinctSources: number;
      distinctExamPapers: number;
      markedSent: number;
      remainingPending: number;
    }>();
    assert.equal(okBody.synced, true);
    assert.equal(okBody.selected, 5);
    assert.equal(okBody.distinctEntities, 3);
    assert.equal(okBody.distinctSources, 1);
    assert.equal(okBody.distinctExamPapers, 2);
    assert.equal(okBody.markedSent, 5);
    assert.equal(okBody.remainingPending, 0);

    // 4. Consume stream -> slaveDb gets post + both papers and advances ExamPaperCacheRevision.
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
    assert.ok(readRes && readRes[0]?.messages.length === 3);
    for (const msg of readRes[0].messages) {
      const ev = parseStreamEvent(msg.message);
      assert.ok(ev);
      await applySyncEvent(ev, masterDb, slaveDb, {});
      await redis.xAck(SYNC_STREAM_KEY, SYNC_GROUP_NAME, msg.id);
    }

    const slavePost = await slaveDb.post.findUniqueOrThrow({
      where: { id: post.id },
    });
    assert.equal(slavePost.examKey, 'upsc-nda');
    const slavePaperA = await slaveDb.examPaper.findUniqueOrThrow({
      where: { id: paperA.id },
    });
    const slavePaperB = await slaveDb.examPaper.findUniqueOrThrow({
      where: { id: paperB.id },
    });
    assert.equal(slavePaperA.previewQuestions, null);
    assert.deepEqual(slavePaperB.previewQuestions, [
      'Question 1: Which river flows through Ladakh?',
    ]);
    const revAfterSync = await slaveDb.examPaperCacheRevision.findUniqueOrThrow(
      {
        where: { singleton: true },
      },
    );
    assert.notEqual(revAfterSync.revision, revBefore?.revision);

    // 5. Partial confirmation leaves unconfirmed EXAM_PAPER row PENDING.
    await recordSourceSyncOutbox(masterDb, source.id);
    await recordExamPaperSyncOutbox(masterDb, paperA.id);
    const partialRes = await publishPendingOutbox({
      database: masterDb,
      env: {},
      publishEvents: async () => new Set([`SOURCE:${source.id}`]),
    });
    assert.equal(partialRes.synced, false);
    assert.equal(partialRes.markedSent, 1);
    assert.equal(partialRes.remainingPending, 1);

    // 6. Flip previewQuestions null <-> populated and delete paperB -> parity + revision advance.
    await masterDb.examPaper.update({
      where: { id: paperA.id },
      data: {
        previewQuestions: ['Updated Question 1'],
        answerKeyStatus: 'FINAL',
        autoCheckEnabled: false,
      },
    });
    await masterDb.examPaper.delete({ where: { id: paperB.id } });
    await applySyncEvent(examPaperSyncEvent(paperA.id), masterDb, slaveDb, {});
    await applySyncEvent(examPaperSyncEvent(paperB.id), masterDb, slaveDb, {});

    const updatedSlaveA = await slaveDb.examPaper.findUniqueOrThrow({
      where: { id: paperA.id },
    });
    assert.deepEqual(updatedSlaveA.previewQuestions, ['Updated Question 1']);
    assert.equal(updatedSlaveA.answerKeyStatus, 'FINAL');
    assert.equal(updatedSlaveA.autoCheckEnabled, false);
    assert.equal(
      await slaveDb.examPaper.findUnique({ where: { id: paperB.id } }),
      null,
    );
    const revAfterDelete =
      await slaveDb.examPaperCacheRevision.findUniqueOrThrow({
        where: { singleton: true },
      });
    assert.notEqual(revAfterDelete.revision, revAfterSync.revision);
  },
);

await test(
  'runBackfill syncs ExamPapers, clears conflicting (examKey, slug) rows, and prunes stale rows',
  { skip: !connection },
  async (t) => {
    const { database: masterDb } = await authDatabase(t, connection!);
    const { database: slaveDb } = await authDatabase(t, connection!);

    const m1 = await masterDb.examPaper.create({
      data: {
        examKey: 'ssc-chsl',
        slug: '2025-chsl-tier-1',
        examName: 'SSC CHSL',
        title: 'SSC CHSL 2025 Tier-1 (Updated)',
        year: 2025,
      },
    });
    const m2 = await masterDb.examPaper.create({
      data: {
        examKey: 'ssc-chsl',
        slug: '2026-chsl-tier-1',
        examName: 'SSC CHSL',
        title: 'SSC CHSL 2026 Tier-1',
        year: 2026,
      },
    });

    await slaveDb.examPaper.createMany({
      data: [
        {
          id: m1.id,
          examKey: 'ssc-chsl',
          slug: '2025-chsl-tier-1',
          examName: 'SSC CHSL',
          title: 'Outdated Title',
          year: 2025,
        },
        {
          id: 'replaced-id',
          examKey: 'ssc-chsl',
          slug: '2026-chsl-tier-1',
          examName: 'SSC CHSL',
          title: 'Old ID Same Slug',
          year: 2026,
        },
        {
          id: 'stale-id',
          examKey: 'rrb-ntpc',
          slug: '2020-ntpc',
          examName: 'RRB NTPC',
          title: 'Stale Paper',
          year: 2020,
        },
      ],
    });

    const counts = await runBackfill(masterDb, slaveDb, {});
    assert.equal(counts.examPapers, 2);

    const slavePapers = await slaveDb.examPaper.findMany({
      orderBy: { slug: 'asc' },
    });
    assert.deepEqual(
      slavePapers.map((p) => ({ id: p.id, slug: p.slug, title: p.title })),
      [
        {
          id: m1.id,
          slug: '2025-chsl-tier-1',
          title: 'SSC CHSL 2025 Tier-1 (Updated)',
        },
        {
          id: m2.id,
          slug: '2026-chsl-tier-1',
          title: 'SSC CHSL 2026 Tier-1',
        },
      ],
    );
  },
);

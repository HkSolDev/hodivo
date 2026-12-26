import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createClient } from 'redis';
import { buildApp } from '../src/app.js';
import {
  runIdempotentPaperBatchImport,
  validateImportPaper,
} from '../src/lib/exam-papers-importer.js';
import { examPaperSyncEvent, SYNC_STREAM_KEY } from '../src/lib/sync-queue.js';
import {
  applySyncEvent,
  parseStreamEvent,
  SYNC_GROUP_NAME,
} from '../src/worker/sync-worker.js';
import { authDatabase } from './helpers/auth-database.js';
import { RedisStreamTestServer } from './helpers/redis-stream-test-server.js';

const connection = process.env.TEST_DATABASE_URL;
const adminToken = 'fictional-import-papers-credential-for-tests';

function makePaper(
  index: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    examKey: `upsc-nda-${index}`,
    slug: `2026-nda-${index}-mathematics`,
    examName: `UPSC NDA & NA ${index}`,
    title: `NDA & NA (I) 2026 Mathematics Set ${index}`,
    year: 2026,
    stageOrPaper: 'Paper-I Mathematics',
    language: 'English / Hindi',
    questionCount: 120,
    durationMinutes: 150,
    maxMarks: 300,
    questionPaperR2Url: `https://files.hodivo.app/papers/nda-${index}.pdf`,
    questionPaperOfficialUrl: `https://upsc.gov.in/uploads/nda-${index}.pdf`,
    questionPaperHash: `${index}`.repeat(64).slice(0, 64),
    questionPaperSizeBytes: 1_500_000 + index,
    answerKeyStatus: 'NONE',
    previewQuestions: [
      `Sample Q1 for NDA ${index}: Evaluate determinant.`,
      `Sample Q2 for NDA ${index}: Find probability.`,
    ],
    ...overrides,
  };
}

await test('POST /api/admin/import-papers enforces auth, Idempotency-Key, bounded batch size, and body limit', async (t) => {
  const unconfiguredApp = buildApp(undefined, { AUTH_ENABLED: 'false' });
  t.after(() => unconfiguredApp.close());
  const disabledRes = await unconfiguredApp.inject({
    method: 'POST',
    url: '/api/admin/import-papers',
    payload: { papers: [makePaper(1)] },
  });
  assert.equal(disabledRes.statusCode, 503);

  const app = buildApp(undefined, {
    AUTH_ENABLED: 'false',
    INGEST_TOKEN: adminToken,
  });
  t.after(() => app.close());

  const unauthRes = await app.inject({
    method: 'POST',
    url: '/api/admin/import-papers',
    headers: { 'idempotency-key': 'paper-unauth' },
    payload: { papers: [makePaper(1)] },
  });
  assert.equal(unauthRes.statusCode, 401);
  assert.equal(unauthRes.headers['cache-control'], 'no-store');

  const missingKeyRes = await app.inject({
    method: 'POST',
    url: '/api/admin/import-papers',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { papers: [makePaper(1)] },
  });
  assert.equal(missingKeyRes.statusCode, 400);

  const badKeyRes = await app.inject({
    method: 'POST',
    url: '/api/admin/import-papers',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'idempotency-key': 'bad key with spaces',
    },
    payload: { papers: [makePaper(1)] },
  });
  assert.equal(badKeyRes.statusCode, 400);

  const mismatchKeyRes = await app.inject({
    method: 'POST',
    url: '/api/admin/import-papers',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'idempotency-key': 'header-key',
    },
    payload: { idempotencyKey: 'body-key', papers: [makePaper(1)] },
  });
  assert.equal(mismatchKeyRes.statusCode, 400);

  for (const emptyPayload of [{ papers: [] }, { items: [] }, [], {}]) {
    const emptyRes = await app.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `empty-${randomUUID()}`,
      },
      payload: emptyPayload,
    });
    assert.equal(emptyRes.statusCode, 400);
  }

  const tooMany = Array.from({ length: 501 }, (_, i) => makePaper(i));
  const oversizedBatch = await app.inject({
    method: 'POST',
    url: '/api/admin/import-papers',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'idempotency-key': 'too-many-papers',
    },
    payload: { papers: tooMany },
  });
  assert.equal(oversizedBatch.statusCode, 400);

  const overBodyLimit = await app.inject({
    method: 'POST',
    url: '/api/admin/import-papers',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'idempotency-key': 'too-big-body',
      'content-type': 'application/json',
    },
    payload: JSON.stringify({
      papers: [makePaper(1, { title: 'x'.repeat(1_100_000) })],
    }),
  });
  assert.equal(overBodyLimit.statusCode, 413);
});

await test('validateImportPaper distinguishes omitted, cleared, and reviewed SEO titles', () => {
  assert.equal(validateImportPaper(makePaper(1)).seoTitle, undefined);
  assert.equal(
    validateImportPaper(makePaper(1, { seoTitle: null })).seoTitle,
    null,
  );
  assert.equal(
    validateImportPaper(makePaper(1, { seoTitle: ' Official paper ' }))
      .seoTitle,
    'Official paper',
  );
  assert.throws(() => validateImportPaper(makePaper(1, { seoTitle: ' ' })), {
    errorCode: 'invalid_seo_title',
  });
});

await test('validateImportPaper distinguishes omitted, cleared, and explicit job associations', () => {
  assert.equal(validateImportPaper(makePaper(1)).jobId, undefined);
  assert.equal(validateImportPaper(makePaper(1, { jobId: null })).jobId, null);
  assert.equal(
    validateImportPaper(makePaper(1, { jobId: 'exact-post' })).jobId,
    'exact-post',
  );
  for (const invalid of ['', '   ', 123, 'x'.repeat(129), 'job\n1']) {
    assert.throws(() => validateImportPaper(makePaper(1, { jobId: invalid })), {
      errorCode: 'invalid_job_id',
    });
  }
});

await test('validateImportPaper accepts third-party CDN URLs for questionPaperOfficialUrl and answerKeyOfficialUrl while preserving R2 and credential checks', () => {
  const careerPower = validateImportPaper(
    makePaper(10, {
      questionPaperOfficialUrl:
        'https://www.careerpower.in/blog/wp-content/uploads/2026/11/29132606/UKPSC-PCS-GS-Prelims-Question-29-Nov-2026.pdf',
      answerKeyOfficialUrl: null,
    }),
  );
  assert.equal(
    careerPower.questionPaperOfficialUrl,
    'https://www.careerpower.in/blog/wp-content/uploads/2026/11/29132606/UKPSC-PCS-GS-Prelims-Question-29-Nov-2026.pdf',
  );

  const testbookAndFreeJobAlert = validateImportPaper(
    makePaper(11, {
      questionPaperOfficialUrl:
        'https://cdn.testbook.com/1793605920599-SSC%20JE.pdf/1793605920.pdf',
      answerKeyOfficialUrl:
        'https://img.freejobalert.com/uploads/2023/04/Final-Answer-Key-UKPSC-Patwari-Posts.pdf',
    }),
  );
  assert.equal(
    testbookAndFreeJobAlert.questionPaperOfficialUrl,
    'https://cdn.testbook.com/1793605920599-SSC%20JE.pdf/1793605920.pdf',
  );
  assert.equal(
    testbookAndFreeJobAlert.answerKeyOfficialUrl,
    'https://img.freejobalert.com/uploads/2023/04/Final-Answer-Key-UKPSC-Patwari-Posts.pdf',
  );

  assert.throws(
    () =>
      validateImportPaper(
        makePaper(12, {
          questionPaperR2Url: 'https://www.sarkariresult.com/nda-paper.pdf',
        }),
      ),
    (err: unknown) =>
      err instanceof Error &&
      'errorCode' in err &&
      err.errorCode === 'blocked_aggregator_url',
  );

  assert.throws(
    () =>
      validateImportPaper(
        makePaper(13, {
          answerKeyOfficialUrl: 'https://user:pass@upsc.gov.in/key.pdf',
        }),
      ),
    (err: unknown) =>
      err instanceof Error &&
      'errorCode' in err &&
      err.errorCode === 'invalid_official_url',
  );
});

await test(
  'import-papers normalizes slugs via slugifySegment, allows files.hodivo.app and third-party paper CDNs, isolates item validation failures, and commits valid items + SyncOutbox',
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

    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `validate-batch-${randomUUID()}`,
      },
      payload: {
        papers: [
          makePaper(1, {
            examKey: '  UPSC NDA & NA  ',
            slug: '2026 NDA (I) Mathematics!!',
            questionPaperR2Url:
              'https://files.hodivo.app/papers/upsc-nda/2026-nda-1.pdf',
            questionPaperOfficialUrl: 'https://cdn.testbook.com/nda-paper.pdf',
          }),
          makePaper(2, {
            questionPaperR2Url: 'https://www.sarkariresult.com/nda-paper.pdf',
          }),
          makePaper(3, {
            answerKeyOfficialUrl: 'https://user:pass@upsc.gov.in/key.pdf',
          }),
          makePaper(4, { year: 1940 }),
          makePaper(5, { answerKeyStatus: 'UNKNOWN' }),
          makePaper(6, { previewQuestions: [''] }),
          { examKey: 'upsc-cds', slug: '2026-cds-1' }, // missing examName/title/year on create
        ],
      },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json<{
      totalItems: number;
      succeeded: number;
      failed: number;
      items: Array<{
        itemIndex: number;
        status: string;
        action?: string;
        examKey?: string;
        slug?: string;
        errorCode?: string;
      }>;
    }>();

    assert.equal(body.totalItems, 7);
    assert.equal(body.succeeded, 1);
    assert.equal(body.failed, 6);
    assert.equal(body.items[0].status, 'SUCCEEDED');
    assert.equal(body.items[0].action, 'created');
    assert.equal(body.items[0].examKey, 'upsc-nda-na');
    assert.equal(body.items[0].slug, '2026-nda-i-mathematics');
    assert.equal(body.items[1].errorCode, 'blocked_aggregator_url');
    assert.equal(body.items[2].errorCode, 'invalid_official_url');
    assert.equal(body.items[3].errorCode, 'invalid_year');
    assert.equal(body.items[4].errorCode, 'invalid_answer_key_status');
    assert.equal(body.items[5].errorCode, 'invalid_preview_questions');
    assert.equal(body.items[6].errorCode, 'missing_exam_name');

    assert.equal(await database.examPaper.count(), 1);
    assert.equal(
      await database.syncOutbox.count({
        where: { entityType: 'EXAM_PAPER', status: 'PENDING' },
      }),
      1,
    );
  },
);

await test(
  'import-papers performs merge-safe partial updates, auto-flips autoCheckEnabled on QP R2 + FINAL AK, and skips unchanged hashes with zero DB/outbox writes',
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

    const qpHash = 'a'.repeat(64);
    const akProvHash = 'b'.repeat(64);
    const akFinalHash = 'c'.repeat(64);

    // 1. Create QP-only paper (NONE, autoCheckEnabled: true).
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `create-${randomUUID()}`,
      },
      payload: {
        papers: [
          {
            examKey: 'upsc-nda',
            slug: '2026-nda-1-maths',
            examName: 'UPSC NDA & NA',
            title: 'NDA (I) 2026 Mathematics',
            year: 2026,
            stageOrPaper: 'Paper-I',
            language: 'English / Hindi',
            questionCount: 120,
            questionPaperR2Url: 'https://files.hodivo.app/papers/nda-qp.pdf',
            questionPaperOfficialUrl: 'https://upsc.gov.in/nda-qp.pdf',
            questionPaperHash: qpHash,
            questionPaperSizeBytes: 2_100_000,
            previewQuestions: ['Q1: Find det(A)', 'Q2: Integrate sin(x)'],
          },
        ],
      },
    });
    assert.equal(createRes.statusCode, 200);
    const createdItem = createRes.json<{
      items: Array<{ paperId: string; action: string }>;
    }>().items[0];
    assert.equal(createdItem.action, 'created');
    const paperId = createdItem.paperId;

    // 2. Partial update adding PROVISIONAL answer key: preserves QP fields & previewQuestions; autoCheckEnabled stays true.
    const provRes = await app.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `prov-${randomUUID()}`,
      },
      payload: {
        items: [
          {
            examKey: 'upsc-nda',
            slug: '2026-nda-1-maths',
            answerKeyR2Url: 'https://files.hodivo.app/keys/nda-ak-prov.pdf',
            answerKeyOfficialUrl: 'https://upsc.gov.in/nda-ak-prov.pdf',
            answerKeyHash: akProvHash,
            answerKeySizeBytes: 350_000,
            answerKeyStatus: 'PROVISIONAL',
            previewQuestions: [],
            questionPaperHash: null,
          },
        ],
      },
    });
    assert.equal(provRes.statusCode, 200);
    assert.equal(
      provRes.json<{ items: Array<{ action: string }> }>().items[0].action,
      'updated',
    );
    const afterProv = await database.examPaper.findUniqueOrThrow({
      where: { id: paperId },
    });
    assert.equal(
      afterProv.questionPaperR2Url,
      'https://files.hodivo.app/papers/nda-qp.pdf',
    );
    assert.equal(afterProv.questionPaperHash, qpHash);
    assert.equal(afterProv.stageOrPaper, 'Paper-I');
    assert.deepEqual(afterProv.previewQuestions, [
      'Q1: Find det(A)',
      'Q2: Integrate sin(x)',
    ]);
    assert.equal(afterProv.answerKeyStatus, 'PROVISIONAL');
    assert.equal(afterProv.autoCheckEnabled, true);

    // 3. Partial update setting FINAL answer key -> auto-flips autoCheckEnabled to false.
    const finalRes = await app.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `final-${randomUUID()}`,
      },
      payload: {
        papers: [
          {
            examKey: 'upsc-nda',
            slug: '2026-nda-1-maths',
            answerKeyR2Url: 'https://files.hodivo.app/keys/nda-ak-final.pdf',
            answerKeyOfficialUrl: 'https://upsc.gov.in/nda-ak-final.pdf',
            answerKeyHash: akFinalHash,
            answerKeySizeBytes: 410_000,
            answerKeyStatus: 'FINAL',
          },
        ],
      },
    });
    assert.equal(finalRes.statusCode, 200);
    const afterFinal = await database.examPaper.findUniqueOrThrow({
      where: { id: paperId },
    });
    assert.equal(afterFinal.answerKeyStatus, 'FINAL');
    assert.equal(afterFinal.autoCheckEnabled, false);
    assert.equal(
      await database.syncOutbox.count({ where: { entityId: paperId } }),
      3,
    );

    // 4. Hash-skip: new Idempotency-Key with matching hashes and no changes -> action: 'skipped', 0 DB/outbox writes.
    const revBeforeSkip =
      await database.examPaperCacheRevision.findUniqueOrThrow({
        where: { singleton: true },
      });
    const skipRes = await app.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `skip-${randomUUID()}`,
      },
      payload: {
        papers: [
          {
            examKey: 'upsc-nda',
            slug: '2026-nda-1-maths',
            questionPaperHash: qpHash,
            answerKeyHash: akFinalHash,
            autoCheckEnabled: null,
          },
        ],
      },
    });
    assert.equal(skipRes.statusCode, 200);
    assert.equal(
      skipRes.json<{ items: Array<{ action: string }> }>().items[0].action,
      'skipped',
    );
    const afterSkip = await database.examPaper.findUniqueOrThrow({
      where: { id: paperId },
    });
    assert.equal(afterSkip.updatedAt.getTime(), afterFinal.updatedAt.getTime());
    assert.equal(afterSkip.autoCheckEnabled, false);
    assert.equal(
      await database.syncOutbox.count({ where: { entityId: paperId } }),
      3,
    );
    const revAfterSkip =
      await database.examPaperCacheRevision.findUniqueOrThrow({
        where: { singleton: true },
      });
    assert.equal(revAfterSkip.revision, revBeforeSkip.revision);

    // 5. Same hashes + changed metadata (isPublished: false, language) -> updates and never flips autoCheckEnabled back to true.
    const metaRes = await app.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `meta-${randomUUID()}`,
      },
      payload: {
        papers: [
          {
            examKey: 'upsc-nda',
            slug: '2026-nda-1-maths',
            questionPaperHash: qpHash,
            answerKeyHash: akFinalHash,
            language: 'Hindi / English',
            isPublished: false,
          },
        ],
      },
    });
    assert.equal(metaRes.statusCode, 200);
    assert.equal(
      metaRes.json<{ items: Array<{ action: string }> }>().items[0].action,
      'updated',
    );
    const afterMeta = await database.examPaper.findUniqueOrThrow({
      where: { id: paperId },
    });
    assert.equal(afterMeta.language, 'Hindi / English');
    assert.equal(afterMeta.isPublished, false);
    assert.equal(afterMeta.autoCheckEnabled, false);
    assert.equal(
      await database.syncOutbox.count({ where: { entityId: paperId } }),
      4,
    );
  },
);

await test(
  'exact paper job association is validated, retained on partial updates, and replicated before the job event',
  { skip: !connection },
  async (t) => {
    const { database: primary } = await authDatabase(t, connection!);
    const { database: replica } = await authDatabase(t, connection!);
    const source = await primary.source.create({
      data: { name: 'Fixture Source', url: 'https://example.test/notice' },
    });
    const exact = await primary.post.create({
      data: {
        sourceId: source.id,
        postName: 'Exact job',
        examKey: 'another-exam',
      },
    });
    const fallback = await primary.post.create({
      data: {
        sourceId: source.id,
        postName: 'Fallback job',
        examKey: 'upsc-nda-1',
      },
    });
    const app = buildApp(
      undefined,
      { AUTH_ENABLED: 'false', INGEST_TOKEN: adminToken },
      replica,
      undefined,
      undefined,
      { database: primary },
    );
    t.after(() => app.close());

    async function submit(key: string, papers: unknown[]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/admin/import-papers',
        headers: {
          authorization: `Bearer ${adminToken}`,
          'idempotency-key': key,
        },
        payload: { papers },
      });
      assert.equal(response.statusCode, 200, response.body);
      return response.json<{
        items: Array<{
          status: string;
          action?: string;
          paperId?: string;
          errorCode?: string;
        }>;
      }>();
    }

    const imported = await submit('paper-job-link', [
      makePaper(1, { jobId: exact.id }),
      makePaper(2, { jobId: 'unknown-post-id' }),
      makePaper(3),
    ]);
    const [linked, unknown, legacy] = imported.items;
    assert.equal(linked.status, 'SUCCEEDED');
    assert.ok(linked.paperId);
    assert.equal(unknown.status, 'FAILED');
    assert.equal(unknown.errorCode, 'unknown_job_id');
    assert.equal(legacy.status, 'SUCCEEDED');
    assert.equal(await primary.examPaper.count(), 2);
    assert.equal(
      await primary.syncOutbox.count({ where: { entityType: 'EXAM_PAPER' } }),
      2,
    );
    assert.equal(await replica.post.count(), 0);

    const event = examPaperSyncEvent(linked.paperId);
    await applySyncEvent(event, primary, replica, {});
    const paperUrl = '/api/papers/upsc-nda-1/2026-nda-1-mathematics';
    async function readPaper() {
      const response = await app.inject({ method: 'GET', url: paperUrl });
      assert.equal(response.statusCode, 200, response.body);
      return response.json<{
        paper: { jobId: string | null };
        jobs: Array<{ id: string }>;
      }>();
    }

    const detail = await readPaper();
    assert.equal(detail.paper.jobId, exact.id);
    assert.deepEqual(
      detail.jobs.map(({ id }) => id),
      [exact.id, fallback.id],
    );

    const partial = {
      examKey: 'upsc-nda-1',
      slug: '2026-nda-1-mathematics',
      answerKeyStatus: 'FINAL',
      answerKeyOfficialUrl: 'https://example.test/answer-key.pdf',
    };
    assert.equal(
      (await submit('paper-answer-key', [partial])).items[0].action,
      'updated',
    );
    await applySyncEvent(event, primary, replica, {});
    assert.equal((await readPaper()).paper.jobId, exact.id);

    assert.equal(
      (await submit('paper-job-clear', [{ ...partial, jobId: null }])).items[0]
        .action,
      'updated',
    );
    await applySyncEvent(event, primary, replica, {});
    const cleared = await readPaper();
    assert.equal(cleared.paper.jobId, null);
    assert.deepEqual(
      cleared.jobs.map(({ id }) => id),
      [fallback.id],
    );
  },
);

await test(
  'import-papers supports replay, 409 conflict, crash-resume, concurrent same-key requests, Redis outage tolerance, and live stream replication to slave-db',
  { skip: !connection },
  async (t) => {
    const { database: masterDb } = await authDatabase(t, connection!);
    const { database: slaveDb } = await authDatabase(t, connection!);

    const redisServer = new RedisStreamTestServer();
    await redisServer.start();
    t.after(() => redisServer.stop());

    // 1. Redis outage still succeeds (200) and leaves EXAM_PAPER outbox PENDING.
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

    const replayKey = `paper-replay-${randomUUID()}`;
    const replayPayload = { papers: [makePaper(10), makePaper(11)] };
    const first = await downApp.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': replayKey,
      },
      payload: replayPayload,
    });
    assert.equal(first.statusCode, 200);
    const firstBody = first.json<{
      replayed: boolean;
      succeeded: number;
      items: unknown[];
    }>();
    assert.equal(firstBody.replayed, false);
    assert.equal(firstBody.succeeded, 2);
    assert.equal(
      await masterDb.syncOutbox.count({
        where: { entityType: 'EXAM_PAPER', status: 'PENDING' },
      }),
      2,
    );

    // Replay returns identical items without duplicate writes.
    const replay = await downApp.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': replayKey,
      },
      payload: replayPayload,
    });
    assert.equal(replay.statusCode, 200);
    const replayBody = replay.json<{ replayed: boolean; items: unknown[] }>();
    assert.equal(replayBody.replayed, true);
    assert.deepEqual(replayBody.items, firstBody.items);
    assert.equal(await masterDb.examPaper.count(), 2);

    // Same key + different payload -> 409 Conflict.
    const conflict = await downApp.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': replayKey,
      },
      payload: { papers: [makePaper(10, { year: 2025 }), makePaper(11)] },
    });
    assert.equal(conflict.statusCode, 409);

    // 2. Crash-resume with afterItemCommit.
    const crashKey = `paper-crash-${randomUUID()}`;
    const crashPayload = {
      papers: [makePaper(20), makePaper(21), makePaper(22)],
    };
    await assert.rejects(
      runIdempotentPaperBatchImport({
        idempotencyKey: crashKey,
        body: crashPayload,
        database: masterDb,
        env: {},
        afterItemCommit: async (idx) => {
          if (idx === 1) throw new Error('simulated paper batch crash');
        },
      }),
      /simulated paper batch crash/,
    );
    assert.equal(await masterDb.examPaper.count(), 2 + 2);

    const resumed = await runIdempotentPaperBatchImport({
      idempotencyKey: crashKey,
      body: crashPayload,
      database: masterDb,
      env: {},
    });
    assert.equal(resumed.replayed, true);
    assert.equal(resumed.succeeded, 3);
    assert.equal(await masterDb.examPaper.count(), 2 + 3);

    // 3. Concurrent requests with live Redis -> zero duplicates + stream event replicates to slaveDb.
    const liveApp = buildApp(
      undefined,
      {
        AUTH_ENABLED: 'false',
        INGEST_TOKEN: adminToken,
        SYNC_REDIS_URL: redisServer.url,
      },
      undefined,
      undefined,
      undefined,
      { database: masterDb },
    );
    t.after(() => liveApp.close());

    const concKey = `paper-conc-${randomUUID()}`;
    const readerSources = {
      questionPaperReaderUrl: 'https://cdn.example.org/document/q',
      answerKeyReaderUrl: 'https://cdn.example.org/document/a',
      questionPaperOfficialUrl: 'https://example.org/exam-notices',
    };
    const concPayload = {
      papers: [
        makePaper(30, readerSources),
        makePaper(31),
        makePaper(32, { questionPaperReaderUrl: 'http://example.org/paper' }),
        { examKey: 'upsc-nda-10', slug: '2026-nda-10-mathematics' },
      ],
    };
    const [c1, c2] = await Promise.all([
      liveApp.inject({
        method: 'POST',
        url: '/api/admin/import-papers',
        headers: {
          authorization: `Bearer ${adminToken}`,
          'idempotency-key': concKey,
        },
        payload: concPayload,
      }),
      liveApp.inject({
        method: 'POST',
        url: '/api/admin/import-papers',
        headers: {
          authorization: `Bearer ${adminToken}`,
          'idempotency-key': concKey,
        },
        payload: concPayload,
      }),
    ]);
    assert.equal(c1.statusCode, 200);
    assert.equal(c2.statusCode, 200);
    assert.deepEqual(
      c1.json<{ items: unknown[] }>().items,
      c2.json<{ items: unknown[] }>().items,
    );
    const items = c1.json<{
      items: Array<{ action?: string; status: string; error?: string }>;
    }>().items;
    assert.equal(items[2].status, 'FAILED');
    assert.match(items[2].error ?? '', /questionPaperReaderUrl/);
    assert.equal(items[3].action, 'skipped');

    const update = await liveApp.inject({
      method: 'POST',
      url: '/api/admin/import-papers',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'idempotency-key': `paper-update-${randomUUID()}`,
      },
      payload: {
        papers: [
          {
            examKey: 'upsc-nda-30',
            slug: '2026-nda-30-mathematics',
            title: 'Updated paper',
            answerKeyReaderUrl: null,
          },
        ],
      },
    });
    assert.equal(update.statusCode, 200);
    assert.equal(
      update.json<{ items: Array<{ action: string }> }>().items[0].action,
      'updated',
    );

    assert.equal(await masterDb.examPaper.count(), 7);
    assert.equal(
      await masterDb.syncOutbox.count({
        where: { entityType: 'EXAM_PAPER', status: 'PENDING' },
      }),
      0,
    );

    // Worker consumes stream -> slaveDb gets all 7 papers.
    const redis = createClient({ url: redisServer.url });
    redis.on('error', () => {});
    await redis.connect();
    t.after(() => redis.destroy());
    await redis.xGroupCreate(SYNC_STREAM_KEY, SYNC_GROUP_NAME, '0', {
      MKSTREAM: true,
    });
    const readRes = (await redis.xReadGroup(
      SYNC_GROUP_NAME,
      'paper-worker',
      { key: SYNC_STREAM_KEY, id: '>' },
      { COUNT: 20 },
    )) as Array<{
      messages: Array<{ id: string; message: Record<string, string> }>;
    }> | null;
    assert.ok(readRes && readRes[0]?.messages.length >= 2);
    for (const msg of readRes[0].messages) {
      const ev = parseStreamEvent(msg.message);
      assert.ok(ev);
      await applySyncEvent(ev, masterDb, slaveDb, {});
      await redis.xAck(SYNC_STREAM_KEY, SYNC_GROUP_NAME, msg.id);
    }
    assert.equal(await slaveDb.examPaper.count(), 7);

    const readApp = buildApp(undefined, { AUTH_ENABLED: 'false' }, slaveDb);
    t.after(() => readApp.close());
    const detail = await readApp.inject(
      '/api/papers/upsc-nda-30/2026-nda-30-mathematics',
    );
    assert.equal(detail.statusCode, 200);
    const { paper } = detail.json<{ paper: Record<string, unknown> }>();
    for (const [field, url] of Object.entries(readerSources)) {
      assert.equal(paper[field], url);
    }
    assert.equal(
      paper.questionPaperR2Url,
      'https://files.hodivo.app/papers/nda-30.pdf',
    );
    const legacy = await readApp.inject(
      '/api/papers/upsc-nda-31/2026-nda-31-mathematics',
    );
    assert.equal(legacy.statusCode, 200);
    assert.equal(
      legacy.json<{ paper: { questionPaperReaderUrl: string | null } }>().paper
        .questionPaperReaderUrl,
      null,
    );
  },
);

test('reader sources accept extensionless HTTPS URLs and identify invalid fields', () => {
  const questionPaperReaderUrl = 'https://cdn.example.org/document/123';
  const answerKeyReaderUrl = 'https://cdn.example.org/document/124';
  const result = validateImportPaper(
    makePaper(1, { questionPaperReaderUrl, answerKeyReaderUrl }),
  );
  assert.equal(result.questionPaperReaderUrl, questionPaperReaderUrl);
  assert.equal(result.answerKeyReaderUrl, answerKeyReaderUrl);
  assert.match(result.questionPaperOfficialUrl ?? '', /upsc\.gov\.in/);
  for (const url of [
    'http://cdn.example.org/document/124',
    'https://user:secret@cdn.example.org/document/124',
    'https://localhost/document/124',
    'https://127.0.0.1/document/124',
  ]) {
    assert.throws(
      () => validateImportPaper(makePaper(1, { answerKeyReaderUrl: url })),
      /answerKeyReaderUrl/,
    );
  }
});

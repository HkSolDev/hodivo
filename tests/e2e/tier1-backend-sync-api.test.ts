import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from 'redis';
import { AnswerKeyStatus } from '../../generated/prisma/index.js';
import { buildJobSlug, slugifySegment } from '../../src/lib/job-slug.js';
import {
  createDualDbSchemas,
  DEAD_NEON_URL,
  runSyncWorkerOnce,
  startBackendApiServer,
  startMockKvRedisServer,
  startSyncWorkerProcess,
} from './helpers/e2e-env.js';

const SYNC_STREAM_KEY = 'hodivo:sync:v1';
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sha256Hex(seed: string): string {
  return createHash('sha256').update(seed).digest('hex');
}

interface PaperInputOverrides {
  examKey?: string;
  slug?: string;
  examName?: string;
  title?: string;
  year?: number;
  stageOrPaper?: string | null;
  language?: string | null;
  questionCount?: number | null;
  durationMinutes?: number | null;
  maxMarks?: number | null;
  questionPaperR2Url?: string | null;
  questionPaperOfficialUrl?: string | null;
  questionPaperHash?: string | null;
  questionPaperSizeBytes?: number | null;
  answerKeyR2Url?: string | null;
  answerKeyOfficialUrl?: string | null;
  answerKeyHash?: string | null;
  answerKeySizeBytes?: number | null;
  answerKeyStatus?: 'NONE' | 'PROVISIONAL' | 'FINAL';
  previewQuestions?: unknown;
  autoCheckEnabled?: boolean;
  isPublished?: boolean;
}

function makePaperInput(
  index: number,
  overrides: PaperInputOverrides = {},
): Record<string, unknown> {
  return {
    examKey: 'upsc-nda',
    slug: `2026-nda-paper-${index}`,
    examName: 'UPSC NDA & NA',
    title: `NDA & NA (I) 2026 Paper ${index}`,
    year: 2026,
    stageOrPaper: `Paper-${index}`,
    language: 'English / Hindi',
    questionCount: 120,
    durationMinutes: 150,
    maxMarks: 300,
    questionPaperR2Url: `https://files.hodivo.app/papers/upsc-nda/2026-nda-paper-${index}-qp.pdf`,
    questionPaperOfficialUrl: `https://www.upsc.gov.in/sites/default/files/nda-2026-${index}.pdf`,
    questionPaperHash: sha256Hex(`qp-${index}`),
    questionPaperSizeBytes: 1_850_000 + index,
    answerKeyR2Url: null,
    answerKeyOfficialUrl: null,
    answerKeyHash: null,
    answerKeySizeBytes: null,
    answerKeyStatus: 'NONE',
    previewQuestions: [
      {
        question: `Sample question ${index}.1: Find the determinant of an identity matrix.`,
        options: ['0', '1', '2', '-1'],
        answer: '1',
      },
      {
        question: `Sample question ${index}.2: What is the value of sin(90 deg)?`,
        options: ['0', '1', '-1', '0.5'],
        answer: '1',
      },
    ],
    isPublished: true,
    ...overrides,
  };
}

function makeJobBundle(
  index: number,
  overrides: {
    sourceUrl?: string;
    sourceName?: string;
    postName?: string;
    vacancies?: number | null;
    examKey?: string | null;
    includeExamKey?: boolean;
    applicationLastDate?: string | null;
  } = {},
): Record<string, unknown> {
  const post: Record<string, unknown> = {
    postName: overrides.postName ?? `Assistant Commandant ${index}`,
    organization: overrides.sourceName ?? `Union Public Service Commission`,
    vacancies:
      overrides.vacancies !== undefined ? overrides.vacancies : 100 + index,
    payLevel: 'Level-10',
    minAge: 20,
    maxAge: 25,
    applicationLastDate:
      overrides.applicationLastDate !== undefined
        ? overrides.applicationLastDate
        : '2027-12-31',
    educationRequired: 'Bachelor Degree',
    minEducationLevel: 'BACHELORS',
  };
  if (overrides.includeExamKey !== false && overrides.examKey !== undefined) {
    post.examKey = overrides.examKey;
  }

  return {
    source: {
      name: overrides.sourceName ?? `Commission ${index}`,
      url:
        overrides.sourceUrl ??
        `https://agency-${index}.gov.in/notices/advt-${index}`,
      officialSiteUrl: `https://agency-${index}.gov.in`,
    },
    researchDetails: {
      advertisementNumber: `ADVT-${index}/2026`,
      officialPostedDate: '2026-11-01',
      locations: ['All India'],
      employmentType: 'Permanent',
      pay: {
        minimum_amount: 56100,
        maximum_amount: 177500,
        currency: 'INR',
        period: 'MONTH',
      },
    },
    posts: [post],
  };
}

async function pollUntil<T>(
  check: () => Promise<T | null>,
  timeoutMs = 8_000,
  intervalMs = 100,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await check();
    if (result !== null) return result;
    await delay(intervalMs);
  }
  throw new Error(`Timed out waiting for condition after ${timeoutMs}ms`);
}

describe('Tier 1 Backend, Sync & Public API E2E (F1–F16)', () => {
  it('T1-01 (F1, F5): dual-DB schema migration deploys cleanly to isolated master and slave Postgres schemas', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    assert.notEqual(dualDb.master.schema, dualDb.slave.schema);

    for (const dbHandle of [dualDb.master, dualDb.slave]) {
      const colResult = await dbHandle.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = 'Post' AND column_name = 'examKey'`,
      );
      assert.equal(colResult.rowCount, 1);

      const enumResult = await dbHandle.query<{ enumlabel: string }>(
        `SELECT e.enumlabel
         FROM pg_enum e
         JOIN pg_type t ON t.oid = e.enumtypid
         JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = current_schema() AND t.typname = 'AnswerKeyStatus'
         ORDER BY e.enumsortorder`,
      );
      assert.deepEqual(
        enumResult.rows.map((r) => r.enumlabel),
        ['NONE', 'PROVISIONAL', 'FINAL'],
      );

      const indexResult = await dbHandle.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()`,
      );
      const indexes = new Set(indexResult.rows.map((r) => r.indexname));
      assert.ok(indexes.has('Post_examKey_idx'));
      assert.ok(indexes.has('ExamPaper_examKey_idx'));
      assert.ok(indexes.has('ExamPaper_examKey_slug_key'));

      const rev0 = await dbHandle.findCacheRevision();
      assert.ok(rev0 && UUID_REGEX.test(rev0));

      const paper = await dbHandle.prisma.examPaper.create({
        data: {
          examKey: 'upsc-nda',
          slug: `t1-01-${randomUUID()}`,
          examName: 'UPSC NDA',
          title: 'NDA Maths 2026',
          year: 2026,
        },
      });
      const rev1 = await dbHandle.findCacheRevision();
      assert.ok(rev1 && rev1 !== rev0);

      await dbHandle.prisma.examPaper.delete({ where: { id: paper.id } });
      const rev2 = await dbHandle.findCacheRevision();
      assert.ok(rev2 && rev2 !== rev1);
    }
  });

  it('T1-02 (F2, F3): creates ExamPaper with NONE, PROVISIONAL, and FINAL AnswerKeyStatus via API', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const res = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-02-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, { answerKeyStatus: 'NONE' }),
          makePaperInput(2, {
            answerKeyStatus: 'PROVISIONAL',
            answerKeyR2Url:
              'https://files.hodivo.app/papers/upsc-nda/2-ak-prov.pdf',
          }),
          makePaperInput(3, {
            answerKeyStatus: 'FINAL',
            answerKeyR2Url:
              'https://files.hodivo.app/papers/upsc-nda/3-ak-final.pdf',
          }),
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      succeeded: number;
      failed: number;
      items: Array<{ status: string; action: string }>;
    };
    assert.equal(body.succeeded, 3);
    assert.equal(body.failed, 0);

    const rows = await dualDb.master.findExamPapers({ examKey: 'upsc-nda' });
    assert.equal(rows.length, 3);
    const statuses = rows.map((r) => r.answerKeyStatus).sort();
    assert.deepEqual(statuses, ['FINAL', 'NONE', 'PROVISIONAL']);
  });

  it('T1-03 (F3, F10): POST /api/admin/import-papers creates multiple papers and returns summary counts', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const res = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-03-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, { examKey: 'upsc-nda', slug: '2026-nda-maths' }),
          makePaperInput(2, { examKey: 'upsc-nda', slug: '2026-nda-gat' }),
          makePaperInput(3, {
            examKey: 'ssc-cgl',
            examName: 'SSC CGL',
            slug: '2025-ssc-cgl-tier-1',
            year: 2025,
          }),
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      batchId?: string;
      idempotencyKey: string;
      replayed: boolean;
      totalItems: number;
      succeeded: number;
      failed: number;
      items: Array<{
        itemIndex: number;
        status: string;
        action?: string;
        paperId?: string;
        examKey?: string;
        slug?: string;
      }>;
    };

    assert.equal(body.replayed, false);
    assert.equal(body.totalItems, 3);
    assert.equal(body.succeeded, 3);
    assert.equal(body.failed, 0);
    assert.equal(body.items.length, 3);
    for (let i = 0; i < 3; i += 1) {
      assert.equal(body.items[i].itemIndex, i);
      assert.equal(body.items[i].status, 'SUCCEEDED');
      assert.equal(body.items[i].action, 'created');
      assert.ok(body.items[i].paperId);
    }

    const stored = await dualDb.master.findExamPapers();
    assert.equal(stored.length, 3);
  });

  it('T1-04 (F9): POST /api/admin/import-papers enforces requireIngestToken with Cache-Control: no-store', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const payload = JSON.stringify({ papers: [makePaperInput(1)] });

    const missingAuth = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': `t1-04-missing-${randomUUID()}`,
      },
      body: payload,
    });
    assert.equal(missingAuth.status, 401);
    assert.equal(missingAuth.headers.get('cache-control'), 'no-store');

    const wrongAuth = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${'wrong-token-'.padEnd(40, 'x')}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-04-wrong-${randomUUID()}`,
      },
      body: payload,
    });
    assert.equal(wrongAuth.status, 401);
    assert.equal(wrongAuth.headers.get('cache-control'), 'no-store');

    const validAuth = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-04-ok-${randomUUID()}`,
      },
      body: payload,
    });
    assert.equal(validAuth.status, 200);
    assert.equal(validAuth.headers.get('cache-control'), 'no-store');
    const body = (await validAuth.json()) as { succeeded: number };
    assert.equal(body.succeeded, 1);
  });

  it('T1-05 (F9): POST /api/admin/import-papers replays identical (Idempotency-Key, payload) without duplicate writes', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const key = `t1-05-idem-${randomUUID()}`;
    const payload = JSON.stringify({ papers: [makePaperInput(1)] });

    const first = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: payload,
    });
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as {
      replayed: boolean;
      items: Array<{ paperId: string }>;
    };
    assert.equal(firstBody.replayed, false);

    const second = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: payload,
    });
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as {
      replayed: boolean;
      items: Array<{ paperId: string }>;
    };
    assert.equal(secondBody.replayed, true);
    assert.deepEqual(secondBody.items, firstBody.items);

    assert.equal((await dualDb.master.findExamPapers()).length, 1);
    assert.equal(
      (await dualDb.master.findSyncOutbox({ entityType: 'EXAM_PAPER' })).length,
      1,
    );
  });

  it('T1-06 (F10): merge-safe partial update on (examKey, slug) preserves stored non-null fields', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const qpUrl = 'https://files.hodivo.app/papers/upsc-nda/2026-nda-1-qp.pdf';
    const preview = [
      { question: 'Q1: Determinant of I_2?', options: ['0', '1'], answer: '1' },
    ];

    const createRes = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-06-create-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, {
            slug: '2026-nda-1-mathematics',
            questionPaperR2Url: qpUrl,
            questionCount: 120,
            durationMinutes: 150,
            maxMarks: 300,
            stageOrPaper: 'Paper-I Mathematics',
            language: 'English / Hindi',
            previewQuestions: preview,
            answerKeyStatus: 'NONE',
          }),
        ],
      }),
    });
    assert.equal(createRes.status, 200);
    const createdPaperId = (
      (await createRes.json()) as { items: Array<{ paperId: string }> }
    ).items[0].paperId;

    const akUrl = 'https://files.hodivo.app/papers/upsc-nda/2026-nda-1-ak.pdf';
    const akHash = sha256Hex('ak-final-1');
    const updateRes = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-06-update-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          {
            examKey: 'upsc-nda',
            slug: '2026-nda-1-mathematics',
            examName: 'UPSC NDA & NA',
            title: 'NDA & NA (I) 2026 Paper 1',
            year: 2026,
            questionPaperR2Url: null,
            questionCount: null,
            previewQuestions: null,
            answerKeyR2Url: akUrl,
            answerKeyOfficialUrl: 'https://www.upsc.gov.in/ak-nda-2026.pdf',
            answerKeyHash: akHash,
            answerKeySizeBytes: 390_000,
            answerKeyStatus: 'FINAL',
          },
        ],
      }),
    });
    assert.equal(updateRes.status, 200);
    const updateBody = (await updateRes.json()) as {
      items: Array<{ action: string; paperId: string }>;
    };
    assert.equal(updateBody.items[0].action, 'updated');
    assert.equal(updateBody.items[0].paperId, createdPaperId);

    const rows = await dualDb.master.findExamPapers({
      examKey: 'upsc-nda',
      slug: '2026-nda-1-mathematics',
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].questionPaperR2Url, qpUrl);
    assert.equal(rows[0].questionCount, 120);
    assert.equal(rows[0].durationMinutes, 150);
    assert.equal(rows[0].maxMarks, 300);
    assert.equal(rows[0].stageOrPaper, 'Paper-I Mathematics');
    assert.deepEqual(rows[0].previewQuestions, preview);
    assert.equal(rows[0].answerKeyR2Url, akUrl);
    assert.equal(rows[0].answerKeyHash, akHash);
    assert.equal(rows[0].answerKeyStatus, 'FINAL');
  });

  it('T1-07 (F10): hash-skip skips DB write and SyncOutbox when incoming hashes match stored hashes', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const paper = makePaperInput(1, {
      slug: '2026-nda-hash-skip',
      questionPaperHash: sha256Hex('stable-qp'),
      answerKeyR2Url: 'https://files.hodivo.app/papers/upsc-nda/stable-ak.pdf',
      answerKeyHash: sha256Hex('stable-ak'),
      answerKeySizeBytes: 400_000,
      answerKeyStatus: 'PROVISIONAL',
    });

    const first = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-07-1-${randomUUID()}`,
      },
      body: JSON.stringify({ papers: [paper] }),
    });
    assert.equal(first.status, 200);

    const beforeRows = await dualDb.master.findExamPapers({
      examKey: 'upsc-nda',
      slug: '2026-nda-hash-skip',
    });
    assert.equal(beforeRows.length, 1);
    const updatedAtBefore = new Date(String(beforeRows[0].updatedAt)).getTime();
    assert.equal(
      (await dualDb.master.findSyncOutbox({ entityType: 'EXAM_PAPER' })).length,
      1,
    );

    await delay(25);

    const second = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-07-2-${randomUUID()}`,
      },
      body: JSON.stringify({ papers: [paper] }),
    });
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as {
      succeeded: number;
      failed: number;
      items: Array<{ status: string; action: string }>;
    };
    assert.equal(secondBody.succeeded, 1);
    assert.equal(secondBody.failed, 0);
    assert.equal(secondBody.items[0].status, 'SUCCEEDED');
    assert.equal(secondBody.items[0].action, 'skipped');

    const afterRows = await dualDb.master.findExamPapers({
      examKey: 'upsc-nda',
      slug: '2026-nda-hash-skip',
    });
    assert.equal(
      new Date(String(afterRows[0].updatedAt)).getTime(),
      updatedAtBefore,
    );
    assert.equal(
      (await dualDb.master.findSyncOutbox({ entityType: 'EXAM_PAPER' })).length,
      1,
    );
  });

  it('T1-08 (F10): autoCheckEnabled auto-flips to false when questionPaperR2Url and FINAL answerKeyStatus coexist and stays false', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-08-1-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, {
            slug: '2026-auto-check',
            answerKeyStatus: 'PROVISIONAL',
            answerKeyR2Url: 'https://files.hodivo.app/papers/upsc-nda/prov.pdf',
            answerKeyHash: sha256Hex('prov'),
          }),
        ],
      }),
    });

    const row1 = await dualDb.master.findExamPapers({
      examKey: 'upsc-nda',
      slug: '2026-auto-check',
    });
    assert.equal(row1[0].autoCheckEnabled, true);

    await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-08-2-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, {
            slug: '2026-auto-check',
            answerKeyStatus: 'FINAL',
            answerKeyR2Url:
              'https://files.hodivo.app/papers/upsc-nda/final.pdf',
            answerKeyHash: sha256Hex('final'),
          }),
        ],
      }),
    });

    const row2 = await dualDb.master.findExamPapers({
      examKey: 'upsc-nda',
      slug: '2026-auto-check',
    });
    assert.equal(row2[0].autoCheckEnabled, false);

    // Subsequent update omitting autoCheckEnabled must never revert false back to true.
    await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-08-3-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, {
            slug: '2026-auto-check',
            maxMarks: 350,
            answerKeyStatus: 'FINAL',
            answerKeyR2Url:
              'https://files.hodivo.app/papers/upsc-nda/final.pdf',
            answerKeyHash: sha256Hex('final'),
          }),
        ],
      }),
    });

    const row3 = await dualDb.master.findExamPapers({
      examKey: 'upsc-nda',
      slug: '2026-auto-check',
    });
    assert.equal(row3[0].maxMarks, 350);
    assert.equal(row3[0].autoCheckEnabled, false);
  });

  it('T1-09 (F11): POST /api/admin/import-jobs stores normalized Post.examKey on create', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const res = await fetch(`${api.url}/api/admin/import-jobs`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-09-${randomUUID()}`,
      },
      body: JSON.stringify({
        bundles: [
          makeJobBundle(1, {
            examKey: '  UPSC   NDA  ',
          }),
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      succeeded: number;
      failed: number;
      items: Array<{ postId?: string; sourceId?: string }>;
    };
    assert.equal(body.succeeded, 1);
    assert.equal(body.failed, 0);
    const postId = body.items[0].postId;
    assert.ok(postId);

    const posts = await dualDb.masterDb.post.findMany({
      where: { id: postId },
    });
    assert.equal(posts.length, 1);
    assert.equal(posts[0].examKey, 'upsc-nda');

    const outbox = await dualDb.master.findSyncOutbox({ entityType: 'SOURCE' });
    assert.equal(outbox.length, 1);
  });

  it('T1-10 (F11): POST /api/admin/import-jobs partial update without examKey preserves existing Post.examKey', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const first = await fetch(`${api.url}/api/admin/import-jobs`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-10-1-${randomUUID()}`,
      },
      body: JSON.stringify({
        bundles: [makeJobBundle(10, { vacancies: 200, examKey: 'upsc-nda' })],
      }),
    });
    assert.equal(first.status, 200);
    const firstPostId = (
      (await first.json()) as { items: Array<{ postId: string }> }
    ).items[0].postId;

    const second = await fetch(`${api.url}/api/admin/import-jobs`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-10-2-${randomUUID()}`,
      },
      body: JSON.stringify({
        bundles: [makeJobBundle(10, { vacancies: 275, includeExamKey: false })],
      }),
    });
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as {
      items: Array<{ action: string; postId: string }>;
    };
    assert.equal(secondBody.items[0].action, 'updated');
    assert.equal(secondBody.items[0].postId, firstPostId);

    const posts = await dualDb.masterDb.post.findMany({
      where: { id: firstPostId },
    });
    assert.equal(posts.length, 1);
    assert.equal(posts[0].vacancies, 275);
    assert.equal(posts[0].examKey, 'upsc-nda');
  });

  it('T1-11 (F12): slugifySegment normalizes diacritics, symbols, parentheticals, and aligns with buildJobSlug', () => {
    assert.equal(
      slugifySegment('Rāṣṭrīya Café e\u0301 — NDA & NA (I)'),
      'rastriya-cafe-e-nda-na-i',
    );
    assert.equal(
      slugifySegment('APPSC Group-II Services (471 Posts)', {
        stripParentheticals: true,
      }),
      'appsc-group-ii-services',
    );
    assert.equal(
      slugifySegment('UPSC — NDA & NA / 2026 Mathematics Paper', {
        maxLength: 28,
      }),
      'upsc-nda-na-2026',
    );

    const jobSlug = buildJobSlug({
      id: 'cmwsjv6b00001ems12345678',
      postName: 'UPSC NDA & NA (I) Recruitment',
      officialPostedDate: '2026-05-10',
    });
    assert.equal(jobSlug, 'upsc-nda-na-recruitment-2026-12345678');
  });

  it('T1-12 (F4, F6): POST /api/admin/import-papers writes SyncOutbox (EXAM_PAPER) atomically and publishes to hodivo:sync:v1', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const syncRedis = await startMockKvRedisServer();
    t.after(() => syncRedis.close());
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: syncRedis.url,
    });
    t.after(() => api.close());

    const revBefore = await dualDb.master.findCacheRevision();
    const res = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-12-${randomUUID()}`,
      },
      body: JSON.stringify({ papers: [makePaperInput(1)] }),
    });
    assert.equal(res.status, 200);
    const paperId = (
      (await res.json()) as { items: Array<{ paperId: string }> }
    ).items[0].paperId;

    const revAfter = await dualDb.master.findCacheRevision();
    assert.notEqual(revAfter, revBefore);

    const outbox = await dualDb.master.findSyncOutbox({
      entityType: 'EXAM_PAPER',
      entityId: paperId,
    });
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].status, 'SENT');
    assert.ok(outbox[0].sentAt !== null);

    const streamEntries = syncRedis.getStreamEntries(SYNC_STREAM_KEY);
    assert.ok(
      streamEntries.some(
        (entry) =>
          entry.message.entityType === 'EXAM_PAPER' &&
          entry.message.entityId === paperId,
      ),
    );
  });

  it('T1-13 (F6): sync-worker upserts ExamPaper from master to slave and bumps ExamPaperCacheRevision', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const syncRedis = await startMockKvRedisServer();
    t.after(() => syncRedis.close());
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: syncRedis.url,
    });
    t.after(() => api.close());
    const worker = await startSyncWorkerProcess({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: syncRedis.url,
    });
    t.after(() => worker.close());

    const revBefore = await dualDb.slave.findCacheRevision();

    const res = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-13-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, {
            slug: '2026-nda-sync-upsert',
            answerKeyStatus: 'FINAL',
            answerKeyR2Url: 'https://files.hodivo.app/papers/upsc-nda/ak.pdf',
          }),
        ],
      }),
    });
    assert.equal(res.status, 200);
    const paperId = (
      (await res.json()) as { items: Array<{ paperId: string }> }
    ).items[0].paperId;

    const syncedRow = await pollUntil(async () => {
      const rows = await dualDb.slave.findExamPapers({
        examKey: 'upsc-nda',
        slug: '2026-nda-sync-upsert',
      });
      return rows[0] ?? null;
    });

    assert.equal(syncedRow.id, paperId);
    assert.equal(syncedRow.answerKeyStatus, 'FINAL');
    const revAfter = await dualDb.slave.findCacheRevision();
    assert.notEqual(revAfter, revBefore);
  });

  it('T1-14 (F6): sync-worker deletes ExamPaper in slave when removed from master', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const syncRedis = await startMockKvRedisServer();
    t.after(() => syncRedis.close());
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: syncRedis.url,
    });
    t.after(() => api.close());
    const worker = await startSyncWorkerProcess({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: syncRedis.url,
    });
    t.after(() => worker.close());

    const createRes = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-14-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [makePaperInput(1, { slug: '2026-nda-sync-delete' })],
      }),
    });
    assert.equal(createRes.status, 200);
    const paperId = (
      (await createRes.json()) as { items: Array<{ paperId: string }> }
    ).items[0].paperId;

    await pollUntil(async () => {
      const rows = await dualDb.slave.findExamPapers({
        examKey: 'upsc-nda',
        slug: '2026-nda-sync-delete',
      });
      return rows.length === 1 ? rows[0] : null;
    });

    const revBeforeDelete = await dualDb.slave.findCacheRevision();
    await dualDb.masterDb.examPaper.delete({ where: { id: paperId } });
    await dualDb.masterDb.syncOutbox.create({
      data: {
        entityType: 'EXAM_PAPER',
        entityId: paperId,
        status: 'PENDING',
      },
    });

    const retryRes = await fetch(`${api.url}/api/admin/sync/retry`, {
      method: 'POST',
      headers: { authorization: `Bearer ${api.ingestToken}` },
    });
    assert.equal(retryRes.status, 200);

    await pollUntil(async () => {
      const rows = await dualDb.slave.findExamPapers({
        examKey: 'upsc-nda',
        slug: '2026-nda-sync-delete',
      });
      return rows.length === 0 ? true : null;
    });

    const revAfterDelete = await dualDb.slave.findCacheRevision();
    assert.notEqual(revAfterDelete, revBeforeDelete);
  });

  it('T1-15 (F6): sync-worker --backfill reconciles missing and stale ExamPaper rows on slaveDb', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const importRes = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-15-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, { slug: '2026-backfill-1' }),
          makePaperInput(2, { slug: '2026-backfill-2' }),
        ],
      }),
    });
    assert.equal(importRes.status, 200);

    // Seed stale row directly on slave that does not exist on master.
    await dualDb.slaveDb.examPaper.create({
      data: {
        id: 'stale-paper-id',
        examKey: 'old-exam',
        slug: 'stale-paper',
        examName: 'Old Exam',
        title: 'Stale Paper',
        year: 2020,
      },
    });

    const backfill = await runSyncWorkerOnce({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    assert.equal(backfill.code, 0, backfill.stderr);

    const masterPapers = await dualDb.master.findExamPapers();
    const slavePapers = await dualDb.slave.findExamPapers();
    assert.equal(slavePapers.length, 2);
    assert.deepEqual(
      slavePapers.map((r) => r.id).sort(),
      masterPapers.map((r) => r.id).sort(),
    );
  });

  it('T1-16 (F6): Redis outage during import-papers leaves SyncOutbox PENDING and POST /api/admin/sync/retry recovers', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const apiDown = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: 'redis://127.0.0.1:1',
    });
    t.after(() => apiDown.close());

    const res = await fetch(`${apiDown.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiDown.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t1-16-${randomUUID()}`,
      },
      body: JSON.stringify({ papers: [makePaperInput(1)] }),
    });
    assert.equal(res.status, 200);
    const paperId = (
      (await res.json()) as { items: Array<{ paperId: string }> }
    ).items[0].paperId;

    const pendingOutbox = await dualDb.master.findSyncOutbox({
      entityType: 'EXAM_PAPER',
      entityId: paperId,
    });
    assert.equal(pendingOutbox.length, 1);
    assert.equal(pendingOutbox[0].status, 'PENDING');
    assert.equal(pendingOutbox[0].sentAt, null);

    const syncRedis = await startMockKvRedisServer();
    t.after(() => syncRedis.close());
    const apiUp = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: syncRedis.url,
    });
    t.after(() => apiUp.close());

    const retryRes = await fetch(`${apiUp.url}/api/admin/sync/retry`, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiUp.ingestToken}` },
    });
    assert.equal(retryRes.status, 200);
    const retryBody = (await retryRes.json()) as {
      status: string;
      synced: boolean;
      markedSent: number;
      remainingPending: number;
    };
    assert.equal(retryBody.status, 'sent_to_redis');
    assert.equal(retryBody.synced, true);
    assert.equal(retryBody.markedSent, 1);
    assert.equal(retryBody.remainingPending, 0);

    const sentOutbox = await dualDb.master.findSyncOutbox({
      entityType: 'EXAM_PAPER',
      entityId: paperId,
    });
    assert.equal(sentOutbox[0].status, 'SENT');
    assert.ok(sentOutbox[0].sentAt !== null);

    const entries = syncRedis.getStreamEntries(SYNC_STREAM_KEY);
    assert.ok(
      entries.some(
        (e) =>
          e.message.entityType === 'EXAM_PAPER' &&
          e.message.entityId === paperId,
      ),
    );
  });

  it('T1-17 (F13): GET /api/papers returns populated exam hubs sorted consistently and excludes unpublished hubs', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const emptyRes = await fetch(`${api.url}/api/papers`);
    assert.equal(emptyRes.status, 200);
    assert.deepEqual(await emptyRes.json(), { hubs: [] });

    await dualDb.slaveDb.examPaper.createMany({
      data: [
        {
          examKey: 'upsc-nda',
          slug: '2025-nda-1',
          examName: 'UPSC NDA & NA',
          title: 'NDA 2025',
          year: 2025,
          isPublished: true,
        },
        {
          examKey: 'upsc-nda',
          slug: '2026-nda-1',
          examName: 'UPSC NDA & NA',
          title: 'NDA 2026',
          year: 2026,
          isPublished: true,
        },
        {
          examKey: 'upsc-nda',
          slug: '2027-nda-draft',
          examName: 'UPSC NDA & NA',
          title: 'NDA 2027 Draft',
          year: 2027,
          isPublished: false,
        },
        {
          examKey: 'ssc-cgl',
          slug: '2024-ssc-cgl-tier-1',
          examName: 'SSC CGL',
          title: 'SSC CGL 2024 Tier 1',
          year: 2024,
          isPublished: true,
        },
        {
          examKey: 'rrb-ntpc',
          slug: '2026-rrb-draft',
          examName: 'RRB NTPC',
          title: 'RRB NTPC Draft',
          year: 2026,
          isPublished: false,
        },
      ],
    });

    const first = await fetch(`${api.url}/api/papers`);
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as {
      hubs: Array<{
        examKey: string;
        examName: string;
        paperCount: number;
        latestYear: number;
      }>;
    };

    assert.equal(firstBody.hubs.length, 2);
    const nda = firstBody.hubs.find((h) => h.examKey === 'upsc-nda');
    const ssc = firstBody.hubs.find((h) => h.examKey === 'ssc-cgl');
    assert.deepEqual(nda, {
      examKey: 'upsc-nda',
      examName: 'UPSC NDA & NA',
      paperCount: 2,
      latestYear: 2026,
    });
    assert.deepEqual(ssc, {
      examKey: 'ssc-cgl',
      examName: 'SSC CGL',
      paperCount: 1,
      latestYear: 2024,
    });

    const second = await fetch(`${api.url}/api/papers`);
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), firstBody);
  });

  it('T1-18 (F14): GET /api/papers/:examKey returns published papers and linked active/recent jobs', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const source = await dualDb.slaveDb.source.create({
      data: {
        name: 'UPSC',
        url: `https://upsc.gov.in/nda-${randomUUID()}`,
      },
    });
    const post = await dualDb.slaveDb.post.create({
      data: {
        sourceId: source.id,
        postName: 'UPSC NDA & NA (I) Examination 2026',
        organization: 'UPSC',
        slug: 'upsc-nda-na-i-2026-abcd1234',
        examKey: 'upsc-nda',
        publishedAt: new Date(),
        applicationLastDate: new Date('2027-12-31T00:00:00Z'),
      },
    });

    await dualDb.slaveDb.examPaper.createMany({
      data: [
        {
          examKey: 'upsc-nda',
          slug: '2026-nda-maths',
          examName: 'UPSC NDA & NA',
          title: 'NDA 2026 Mathematics',
          year: 2026,
          questionPaperR2Url: 'https://files.hodivo.app/papers/nda-m.pdf',
          answerKeyR2Url: 'https://files.hodivo.app/papers/nda-m-ak.pdf',
          answerKeyStatus: AnswerKeyStatus.FINAL,
          isPublished: true,
        },
        {
          examKey: 'upsc-nda',
          slug: '2025-nda-gat',
          examName: 'UPSC NDA & NA',
          title: 'NDA 2025 GAT',
          year: 2025,
          questionPaperR2Url: 'https://files.hodivo.app/papers/nda-g.pdf',
          answerKeyStatus: AnswerKeyStatus.NONE,
          isPublished: true,
        },
        {
          examKey: 'upsc-nda',
          slug: '2026-nda-hidden',
          examName: 'UPSC NDA & NA',
          title: 'NDA Hidden Draft',
          year: 2026,
          isPublished: false,
        },
      ],
    });

    const res = await fetch(`${api.url}/api/papers/upsc-nda`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      examKey: string;
      examName: string;
      papers: Array<{
        slug: string;
        questionPaperR2Url: string | null;
        answerKeyR2Url: string | null;
        answerKeyStatus: string;
      }>;
      jobs: Array<{ id: string; slug: string | null; postName: string }>;
    };

    assert.equal(body.examKey, 'upsc-nda');
    assert.equal(body.examName, 'UPSC NDA & NA');
    assert.equal(body.papers.length, 2);
    assert.ok(body.papers.every((p) => p.slug !== '2026-nda-hidden'));
    const maths = body.papers.find((p) => p.slug === '2026-nda-maths');
    assert.ok(maths);
    assert.equal(
      maths.questionPaperR2Url,
      'https://files.hodivo.app/papers/nda-m.pdf',
    );
    assert.equal(
      maths.answerKeyR2Url,
      'https://files.hodivo.app/papers/nda-m-ak.pdf',
    );
    assert.equal(maths.answerKeyStatus, 'FINAL');
    assert.equal(body.jobs.length, 1);
    assert.equal(body.jobs[0].id, post.id);
  });

  it('T1-19 (F14): GET /api/papers/:examKey returns 200 with papers: [] for known job-only hub', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const source = await dualDb.slaveDb.source.create({
      data: {
        name: 'IBPS',
        url: `https://www.ibps.in/po-${randomUUID()}`,
      },
    });
    const post = await dualDb.slaveDb.post.create({
      data: {
        sourceId: source.id,
        postName: 'IBPS PO CRP-XVI Recruitment 2026',
        organization: 'IBPS',
        slug: 'ibps-po-crp-xvi-2026-efgh5678',
        examKey: 'ibps-po',
        publishedAt: new Date(),
        applicationLastDate: new Date('2027-12-31T00:00:00Z'),
      },
    });

    const res = await fetch(`${api.url}/api/papers/ibps-po`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      examKey: string;
      examName: string | null;
      papers: unknown[];
      jobs: Array<{ id: string }>;
    };
    assert.equal(body.examKey, 'ibps-po');
    assert.equal(body.examName, null);
    assert.deepEqual(body.papers, []);
    assert.equal(body.jobs.length, 1);
    assert.equal(body.jobs[0].id, post.id);
  });

  it('T1-20 (F15): GET /api/papers/:examKey/:slug returns full published paper detail and jobs', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const source = await dualDb.slaveDb.source.create({
      data: {
        name: 'UPSC',
        url: `https://upsc.gov.in/nda-detail-${randomUUID()}`,
      },
    });
    const post = await dualDb.slaveDb.post.create({
      data: {
        sourceId: source.id,
        postName: 'NDA & NA Examination (I) 2026',
        organization: 'UPSC',
        slug: 'nda-na-i-2026-ijkl9012',
        examKey: 'upsc-nda',
        publishedAt: new Date(),
        applicationLastDate: new Date('2027-12-31T00:00:00Z'),
      },
    });

    const preview = [
      { question: 'If A is 2x2 matrix with det(A)=3, find det(2A).' },
    ];
    const paper = await dualDb.slaveDb.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2026-nda-1-mathematics-paper-answer-key',
        examName: 'UPSC NDA & NA',
        title: 'NDA & NA (I) 2026 Mathematics',
        year: 2026,
        stageOrPaper: 'Paper-I Mathematics',
        language: 'English / Hindi',
        questionCount: 120,
        durationMinutes: 150,
        maxMarks: 300,
        questionPaperR2Url: 'https://files.hodivo.app/papers/nda-qp.pdf',
        questionPaperOfficialUrl: 'https://www.upsc.gov.in/nda-qp.pdf',
        questionPaperSizeBytes: 1_900_000,
        answerKeyR2Url: 'https://files.hodivo.app/papers/nda-ak.pdf',
        answerKeyOfficialUrl: 'https://www.upsc.gov.in/nda-ak.pdf',
        answerKeySizeBytes: 380_000,
        answerKeyStatus: AnswerKeyStatus.FINAL,
        previewQuestions: preview,
        isPublished: true,
      },
    });

    const res = await fetch(
      `${api.url}/api/papers/upsc-nda/2026-nda-1-mathematics-paper-answer-key`,
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      paper: Record<string, unknown>;
      jobs: Array<{ id: string }>;
    };
    assert.equal(body.paper.id, paper.id);
    assert.equal(body.paper.examKey, 'upsc-nda');
    assert.equal(body.paper.title, 'NDA & NA (I) 2026 Mathematics');
    assert.equal(
      body.paper.questionPaperR2Url,
      'https://files.hodivo.app/papers/nda-qp.pdf',
    );
    assert.equal(
      body.paper.answerKeyR2Url,
      'https://files.hodivo.app/papers/nda-ak.pdf',
    );
    assert.equal(body.paper.answerKeyStatus, 'FINAL');
    assert.deepEqual(body.paper.previewQuestions, preview);
    assert.equal(body.jobs.length, 1);
    assert.equal(body.jobs[0].id, post.id);
  });

  it('T1-21 (F16): GET /api/jobs/:id includes published papers matching Post.examKey', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const source = await dualDb.slaveDb.source.create({
      data: {
        name: 'UPSC',
        url: `https://upsc.gov.in/job-papers-${randomUUID()}`,
      },
    });
    const post = await dualDb.slaveDb.post.create({
      data: {
        sourceId: source.id,
        postName: 'UPSC NDA & NA (I) 2026',
        organization: 'UPSC',
        slug: 'upsc-nda-na-i-2026-mnop3456',
        examKey: 'upsc-nda',
        publishedAt: new Date(),
      },
    });

    await dualDb.slaveDb.examPaper.createMany({
      data: [
        {
          examKey: 'upsc-nda',
          slug: '2026-nda-maths',
          examName: 'UPSC NDA & NA',
          title: 'NDA 2026 Maths',
          year: 2026,
          isPublished: true,
        },
        {
          examKey: 'upsc-nda',
          slug: '2025-nda-gat',
          examName: 'UPSC NDA & NA',
          title: 'NDA 2025 GAT',
          year: 2025,
          isPublished: true,
        },
        {
          examKey: 'upsc-nda',
          slug: '2026-nda-unpub',
          examName: 'UPSC NDA & NA',
          title: 'NDA Unpublished',
          year: 2026,
          isPublished: false,
        },
        {
          examKey: 'ssc-cgl',
          slug: '2026-cgl-tier-1',
          examName: 'SSC CGL',
          title: 'SSC CGL 2026',
          year: 2026,
          isPublished: true,
        },
      ],
    });

    for (const identifier of [post.id, post.slug!]) {
      const res = await fetch(`${api.url}/api/jobs/${identifier}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const body = (await res.json()) as {
        id: string;
        papers: Array<{ examKey: string; slug: string }>;
      };
      assert.equal(body.id, post.id);
      assert.equal(body.papers.length, 2);
      assert.ok(body.papers.every((p) => p.examKey === 'upsc-nda'));
      assert.ok(body.papers.every((p) => p.slug !== '2026-nda-unpub'));
    }
  });

  it('T1-22 (F16): GET /api/jobs/:id returns papers: [] when Post.examKey is null or has no published papers', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const source = await dualDb.slaveDb.source.create({
      data: {
        name: 'JKSSB',
        url: `https://jkssb.nic.in/notice-${randomUUID()}`,
      },
    });
    const nullKeyPost = await dualDb.slaveDb.post.create({
      data: {
        sourceId: source.id,
        postName: 'General Clerk',
        slug: 'general-clerk-2026-qrst7890',
        examKey: null,
        publishedAt: new Date(),
      },
    });
    const unpubKeyPost = await dualDb.slaveDb.post.create({
      data: {
        sourceId: source.id,
        postName: 'JKSSB Driver',
        slug: 'jkssb-driver-2026-uvwx1122',
        examKey: 'jkssb-driver',
        publishedAt: new Date(),
      },
    });
    await dualDb.slaveDb.examPaper.create({
      data: {
        examKey: 'jkssb-driver',
        slug: '2025-jkssb-driver-draft',
        examName: 'JKSSB Driver',
        title: 'JKSSB Driver Draft',
        year: 2025,
        isPublished: false,
      },
    });

    for (const postId of [nullKeyPost.id, unpubKeyPost.id]) {
      const res = await fetch(`${api.url}/api/jobs/${postId}`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as { papers: unknown[] };
      assert.deepEqual(body.papers, []);
    }
  });

  it('T1-23 (F7): Redis read cache (hodivo:papers:*) serves warm hits and invalidates on ExamPaperCacheRevision change', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const jobsRedis = await startMockKvRedisServer();
    t.after(() => jobsRedis.close());
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      jobsRedisUrl: jobsRedis.url,
    });
    t.after(() => api.close());

    await dualDb.slaveDb.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2025-nda-cache-test',
        examName: 'UPSC NDA & NA',
        title: 'NDA 2025 Cache Test',
        year: 2025,
        isPublished: true,
      },
    });

    const redisClient = createClient({ url: jobsRedis.url });
    redisClient.on('error', () => {});
    await redisClient.connect();
    t.after(() => redisClient.destroy());

    const rev1 = await dualDb.slave.findCacheRevision();
    assert.ok(rev1);

    const warmRes1 = await fetch(`${api.url}/api/papers`);
    assert.equal(warmRes1.status, 200);

    const cachedKeys1 = await redisClient.keys('hodivo:papers:*');
    assert.ok(
      cachedKeys1.length > 0,
      'Expected warm GET /api/papers to populate hodivo:papers:* in Redis',
    );

    // Mutate the cached Redis payload directly under rev1 to prove second read is served from Redis.
    const targetKey = cachedKeys1[0];
    const rawCached = await redisClient.get(targetKey);
    assert.ok(rawCached);
    const parsedCached = JSON.parse(rawCached) as {
      hubs: Array<{ examKey: string; examName: string }>;
    };
    parsedCached.hubs[0].examName = 'UPSC NDA & NA (Cached Hit)';
    await redisClient.set(targetKey, JSON.stringify(parsedCached));

    const warmRes2 = await fetch(`${api.url}/api/papers`);
    assert.equal(warmRes2.status, 200);
    const warmBody2 = (await warmRes2.json()) as {
      hubs: Array<{ examName: string }>;
    };
    assert.equal(warmBody2.hubs[0].examName, 'UPSC NDA & NA (Cached Hit)');

    // Adding a second published paper bumps ExamPaperCacheRevision, invalidating stale rev1 cache.
    await dualDb.slaveDb.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2026-nda-cache-test-2',
        examName: 'UPSC NDA & NA',
        title: 'NDA 2026 Cache Test 2',
        year: 2026,
        isPublished: true,
      },
    });
    const rev2 = await dualDb.slave.findCacheRevision();
    assert.notEqual(rev2, rev1);

    const freshRes = await fetch(`${api.url}/api/papers`);
    assert.equal(freshRes.status, 200);
    const freshBody = (await freshRes.json()) as {
      hubs: Array<{ examName: string; paperCount: number; latestYear: number }>;
    };
    assert.equal(freshBody.hubs[0].examName, 'UPSC NDA & NA');
    assert.equal(freshBody.hubs[0].paperCount, 2);
    assert.equal(freshBody.hubs[0].latestYear, 2026);
  });

  it('T1-24 (F8): strict prismaRead boundary succeeds on all 4 public endpoints with dead Neon DATABASE_URL', async (t) => {
    const dualDb = await createDualDbSchemas(t);

    const source = await dualDb.slaveDb.source.create({
      data: {
        name: 'UPSC',
        url: `https://upsc.gov.in/zero-neon-${randomUUID()}`,
      },
    });
    const post = await dualDb.slaveDb.post.create({
      data: {
        sourceId: source.id,
        postName: 'UPSC NDA & NA 2026',
        organization: 'UPSC',
        slug: 'upsc-nda-2026-zero1234',
        examKey: 'upsc-nda',
        publishedAt: new Date(),
        applicationLastDate: new Date('2027-12-31T00:00:00Z'),
      },
    });
    await dualDb.slaveDb.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2026-nda-zero-neon',
        examName: 'UPSC NDA & NA',
        title: 'NDA 2026 Zero Neon',
        year: 2026,
        isPublished: true,
      },
    });
    await dualDb.slaveDb.mockQuestion.create({
      data: {
        id: 'ssc-cgl-zero-neon-q1',
        sourcePaperId: 'ssc-cgl-zero-neon',
        sourceQuestionNumber: 1,
        section: 'quantitative-aptitude',
        topic: 'percentage',
        language: 'en',
        prompt: 'What is 10% of 200?',
        options: [
          { id: 'a', text: '10' },
          { id: 'b', text: '20' },
          { id: 'c', text: '30' },
          { id: 'd', text: '40' },
        ],
        correctOptionId: 'b',
        explanation: '10% of 200 is 20.',
        answerSource: 'official_final',
      },
    });
    await dualDb.slaveDb.mockTestSet.create({
      data: {
        id: 'set-ssc-cgl-zero-neon',
        examKey: 'ssc-cgl',
        setSlug: '2024-tier-2-paper-1-zero-neon',
        title: 'SSC CGL Zero Neon Set',
        questionIds: ['ssc-cgl-zero-neon-q1'],
        isCountOnly: true,
      },
    });

    const api = await startBackendApiServer({
      masterUrl: DEAD_NEON_URL,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const r1 = await fetch(`${api.url}/api/papers`);
    assert.equal(r1.status, 200);
    assert.equal(((await r1.json()) as { hubs: unknown[] }).hubs.length, 1);

    const r2 = await fetch(`${api.url}/api/papers/upsc-nda`);
    assert.equal(r2.status, 200);
    assert.equal(((await r2.json()) as { papers: unknown[] }).papers.length, 1);

    const r3 = await fetch(`${api.url}/api/papers/upsc-nda/2026-nda-zero-neon`);
    assert.equal(r3.status, 200);
    assert.equal(
      ((await r3.json()) as { paper: { slug: string } }).paper.slug,
      '2026-nda-zero-neon',
    );

    const r4 = await fetch(`${api.url}/api/jobs/${post.id}`);
    assert.equal(r4.status, 200);
    assert.equal(((await r4.json()) as { papers: unknown[] }).papers.length, 1);

    const r5 = await fetch(`${api.url}/api/mock-tests`);
    assert.equal(r5.status, 200);
    assert.equal(((await r5.json()) as { exams: unknown[] }).exams.length, 1);

    const r6 = await fetch(`${api.url}/api/mock-tests/ssc-cgl`);
    assert.equal(r6.status, 200);
    assert.equal(
      ((await r6.json()) as { totalQuestions: number }).totalQuestions,
      1,
    );

    const r7 = await fetch(
      `${api.url}/api/mock-tests/ssc-cgl/2024-tier-2-paper-1-zero-neon`,
    );
    assert.equal(r7.status, 200);
    assert.equal(
      ((await r7.json()) as { setSlug: string }).setSlug,
      '2024-tier-2-paper-1-zero-neon',
    );
  });

  it('T1-25 (F4, F16): GET /api/jobs/:id cache refreshes when a linked ExamPaper is published on slaveDb', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const jobsRedis = await startMockKvRedisServer();
    t.after(() => jobsRedis.close());
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      jobsRedisUrl: jobsRedis.url,
    });
    t.after(() => api.close());

    const source = await dualDb.slaveDb.source.create({
      data: {
        name: 'UPSC',
        url: `https://upsc.gov.in/job-cache-${randomUUID()}`,
      },
    });
    const post = await dualDb.slaveDb.post.create({
      data: {
        sourceId: source.id,
        postName: 'UPSC NDA & NA (II) 2026',
        organization: 'UPSC',
        slug: 'upsc-nda-ii-2026-wxyz5678',
        examKey: 'upsc-nda',
        publishedAt: new Date(),
      },
    });

    const first = await fetch(`${api.url}/api/jobs/${post.id}`);
    assert.equal(first.status, 200);
    assert.deepEqual(
      ((await first.json()) as { papers: unknown[] }).papers,
      [],
    );

    // Publish a paper on slaveDb -> trigger bumps ExamPaperCacheRevision.
    await dualDb.slaveDb.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2026-nda-ii-maths',
        examName: 'UPSC NDA & NA',
        title: 'NDA (II) 2026 Maths',
        year: 2026,
        isPublished: true,
      },
    });

    const second = await fetch(`${api.url}/api/jobs/${post.id}`);
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as {
      papers: Array<{ slug: string }>;
    };
    assert.equal(secondBody.papers.length, 1);
    assert.equal(secondBody.papers[0].slug, '2026-nda-ii-maths');
  });
});

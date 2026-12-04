import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import net from 'node:net';
import { describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from 'redis';
import { slugifySegment } from '../../src/lib/job-slug.js';
import {
  createDualDbSchemas,
  startBackendApiServer,
  startMockKvRedisServer,
} from './helpers/e2e-env.js';

function sha256Hex(seed: string): string {
  return createHash('sha256').update(seed).digest('hex');
}

function makePaperInput(
  index: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    examKey: 'upsc-nda',
    slug: `2026-nda-boundary-${index}`,
    examName: 'UPSC NDA & NA',
    title: `NDA & NA (I) 2026 Boundary ${index}`,
    year: 2026,
    stageOrPaper: `Paper-${index}`,
    language: 'English / Hindi',
    questionCount: 120,
    durationMinutes: 150,
    maxMarks: 300,
    questionPaperR2Url: `https://files.hodivo.app/papers/upsc-nda/boundary-${index}-qp.pdf`,
    questionPaperOfficialUrl: `https://www.upsc.gov.in/sites/default/files/boundary-${index}.pdf`,
    questionPaperHash: sha256Hex(`boundary-qp-${index}`),
    questionPaperSizeBytes: 1_500_000 + index,
    answerKeyStatus: 'NONE',
    isPublished: true,
    ...overrides,
  };
}

function makeJobBundle(
  index: number,
  overrides: { examKey?: unknown } = {},
): Record<string, unknown> {
  const post: Record<string, unknown> = {
    postName: `Boundary Officer ${index}`,
    organization: `Commission ${index}`,
    vacancies: 25 + index,
    payLevel: 'Level-7',
    minAge: 21,
    maxAge: 32,
    applicationLastDate: '2027-12-31',
    educationRequired: 'Bachelor Degree',
    minEducationLevel: 'BACHELORS',
  };
  if ('examKey' in overrides) {
    post.examKey = overrides.examKey;
  }

  return {
    source: {
      name: `Commission ${index}`,
      url: `https://boundary-agency-${index}.gov.in/notices/advt-${index}`,
      officialSiteUrl: `https://boundary-agency-${index}.gov.in`,
    },
    researchDetails: {
      advertisementNumber: `BOUND-${index}/2026`,
      officialPostedDate: '2026-11-01',
      locations: ['All India'],
      employmentType: 'Permanent',
      pay: {
        minimum_amount: 44900,
        maximum_amount: 142400,
        currency: 'INR',
        period: 'MONTH',
      },
    },
    posts: [post],
  };
}

interface RespProxyHandle {
  url: string;
  close: () => Promise<void>;
}

async function startRespInterceptProxy(
  upstreamPort: number,
  onClientData: (chunk: Buffer) => Promise<void>,
): Promise<RespProxyHandle> {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((clientSocket) => {
    const upstream = net.createConnection({
      host: '127.0.0.1',
      port: upstreamPort,
    });
    sockets.add(clientSocket);
    sockets.add(upstream);

    clientSocket.on('error', () => {});
    upstream.on('error', () => {});

    let queue = Promise.resolve();
    clientSocket.on('data', (chunk: Buffer) => {
      queue = queue.then(async () => {
        if (clientSocket.destroyed || upstream.destroyed) return;
        await onClientData(chunk);
        if (!upstream.destroyed) {
          upstream.write(chunk);
        }
      });
    });

    upstream.on('data', (chunk: Buffer) => {
      if (!clientSocket.destroyed) {
        clientSocket.write(chunk);
      }
    });

    const cleanupPair = () => {
      sockets.delete(clientSocket);
      sockets.delete(upstream);
      if (!clientSocket.destroyed) clientSocket.destroy();
      if (!upstream.destroyed) upstream.destroy();
    };
    clientSocket.on('close', cleanupPair);
    upstream.on('close', cleanupPair);
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind RESP intercept proxy.');
  }

  return {
    url: `redis://127.0.0.1:${address.port}`,
    async close() {
      for (const s of [...sockets]) {
        s.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

describe('Tier 2 Backend, Sync & API Boundaries & Negative Cases (F1–F16)', () => {
  it('T2-01 (F9): POST /api/admin/import-papers returns 503 when INGEST_TOKEN is unset', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      ingestToken: '',
    });
    t.after(() => api.close());

    const res = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': `t2-01-${randomUUID()}`,
      },
      body: JSON.stringify({ papers: [makePaperInput(1)] }),
    });
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { error: 'Ingestion is unavailable.' });
  });

  it('T2-02 (F9): POST /api/admin/import-papers rejects missing, malformed, short, oversized, or wrong Bearer tokens with 401', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const badHeaders: Array<string | undefined> = [
      undefined,
      'Basic dXNlcjpwYXNz',
      'Bearer short-token',
      `Bearer ${'a'.repeat(513)}`,
      `Bearer ${'wrong-token-value-'.padEnd(40, 'z')}`,
    ];

    for (const auth of badHeaders) {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'idempotency-key': `t2-02-${randomUUID()}`,
      };
      if (auth !== undefined) headers.authorization = auth;

      const res = await fetch(`${api.url}/api/admin/import-papers`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ papers: [makePaperInput(1)] }),
      });
      assert.equal(res.status, 401);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await res.json(), { error: 'Unauthorized' });
    }
    assert.equal((await dualDb.master.findExamPapers()).length, 0);
  });

  it('T2-03 (F9): POST /api/admin/import-papers rejects missing, empty, space-containing, and 129-char Idempotency-Key with 400', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const badKeys: Array<string | undefined> = [
      undefined,
      '',
      'bad key with spaces',
      'a'.repeat(129),
      'bad/slash',
    ];

    for (const key of badKeys) {
      const headers: Record<string, string> = {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
      };
      if (key !== undefined) headers['idempotency-key'] = key;

      const res = await fetch(`${api.url}/api/admin/import-papers`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ papers: [makePaperInput(1)] }),
      });
      assert.equal(res.status, 400);
    }
    assert.equal((await dualDb.master.findExamPapers()).length, 0);
  });

  it('T2-04 (F9): POST /api/admin/import-papers rejects conflicting Idempotency-Key header vs body.idempotencyKey with 400', async (t) => {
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
        'idempotency-key': 'header-key-1',
      },
      body: JSON.stringify({
        idempotencyKey: 'body-key-2',
        papers: [makePaperInput(1)],
      }),
    });
    assert.equal(res.status, 400);
    assert.equal((await dualDb.master.findExamPapers()).length, 0);
  });

  it('T2-05 (F9): reusing Idempotency-Key with modified payload returns 409 Conflict and preserves original DB state', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const key = `t2-05-${randomUUID()}`;
    const first = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify({ papers: [makePaperInput(1, { year: 2025 })] }),
    });
    assert.equal(first.status, 200);

    const conflict = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify({ papers: [makePaperInput(1, { year: 2026 })] }),
    });
    assert.equal(conflict.status, 409);

    const rows = await dualDb.master.findExamPapers();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].year, 2025);
  });

  it('T2-06 (F9): rejects empty papers array, non-object JSON body, and > 500 items with 400 and zero DB writes', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const badPayloads: unknown[] = [
      { papers: [] },
      'str',
      {
        papers: Array.from({ length: 501 }, (_, i) => makePaperInput(i + 1)),
      },
    ];

    for (const payload of badPayloads) {
      const res = await fetch(`${api.url}/api/admin/import-papers`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${api.ingestToken}`,
          'content-type': 'application/json',
          'idempotency-key': `t2-06-${randomUUID()}`,
        },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400);
    }
    assert.equal((await dualDb.master.findExamPapers()).length, 0);
  });

  it('T2-07 (F10): isolates invalid year (1949, 2101, 2026.5, "2026") and missing title/examName as FAILED while sibling succeeds', async (t) => {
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
        'idempotency-key': `t2-07-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, { year: 1949 }),
          makePaperInput(2, { year: 2101 }),
          makePaperInput(3, { year: 2026.5 }),
          makePaperInput(4, { year: '2026' }),
          makePaperInput(5, { title: '' }),
          makePaperInput(6, { examName: '' }),
          makePaperInput(7, { slug: '2026-nda-valid-sibling' }),
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      totalItems: number;
      succeeded: number;
      failed: number;
      items: Array<{ itemIndex: number; status: string }>;
    };

    assert.equal(body.totalItems, 7);
    assert.equal(body.succeeded, 1);
    assert.equal(body.failed, 6);
    for (let i = 0; i < 6; i += 1) {
      assert.equal(body.items[i].status, 'FAILED');
    }
    assert.equal(body.items[6].status, 'SUCCEEDED');

    const stored = await dualDb.master.findExamPapers();
    assert.equal(stored.length, 1);
    assert.equal(stored[0].slug, '2026-nda-valid-sibling');
  });

  it('T2-08 (F10): isolates invalid answerKeyStatus and non-positive questionCount/durationMinutes as FAILED', async (t) => {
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
        'idempotency-key': `t2-08-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, { answerKeyStatus: 'INVALID' }),
          makePaperInput(2, { questionCount: 0 }),
          makePaperInput(3, { durationMinutes: -5 }),
          makePaperInput(4, { slug: '2026-valid-stats' }),
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      succeeded: number;
      failed: number;
      items: Array<{ status: string }>;
    };
    assert.equal(body.succeeded, 1);
    assert.equal(body.failed, 3);
    assert.equal(body.items[0].status, 'FAILED');
    assert.equal(body.items[1].status, 'FAILED');
    assert.equal(body.items[2].status, 'FAILED');
    assert.equal(body.items[3].status, 'SUCCEEDED');
  });

  it('T2-09 (F10): rejects blocked aggregator URLs across official and R2 URL fields', async (t) => {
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
        'idempotency-key': `t2-09-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, {
            questionPaperOfficialUrl: 'https://www.sarkariresult.com/nda.pdf',
          }),
          makePaperInput(2, {
            answerKeyOfficialUrl: 'https://testbook.com/upsc-nda-key.pdf',
          }),
          makePaperInput(3, {
            questionPaperR2Url: 'https://adda247.com/papers/nda.pdf',
          }),
          makePaperInput(4, {
            answerKeyR2Url: 'https://www.freejobalert.com/key.pdf',
          }),
          makePaperInput(5, { slug: '2026-official-clean' }),
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      succeeded: number;
      failed: number;
      items: Array<{ status: string }>;
    };
    assert.equal(body.succeeded, 1);
    assert.equal(body.failed, 4);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(body.items[i].status, 'FAILED');
    }

    const stored = await dualDb.master.findExamPapers();
    assert.equal(stored.length, 1);
    assert.equal(stored[0].slug, '2026-official-clean');
  });

  it('T2-10 (F10): rejects javascript:, ftp://, and credentialed URLs as FAILED', async (t) => {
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
        'idempotency-key': `t2-10-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, {
            questionPaperOfficialUrl: 'javascript:alert(1)',
          }),
          makePaperInput(2, {
            answerKeyOfficialUrl: 'ftp://upsc.gov.in/ak.pdf',
          }),
          makePaperInput(3, {
            questionPaperOfficialUrl: 'https://user:pass@upsc.gov.in/qp.pdf',
          }),
          makePaperInput(4, { slug: '2026-valid-scheme' }),
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { succeeded: number; failed: number };
    assert.equal(body.succeeded, 1);
    assert.equal(body.failed, 3);
    assert.equal((await dualDb.master.findExamPapers()).length, 1);
  });

  it('T2-11 (F10): omitting or nulling questionPaperR2Url and previewQuestions during PROVISIONAL -> FINAL update preserves stored fields', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const qpUrl = 'https://files.hodivo.app/papers/upsc-nda/2026-qp.pdf';
    const preview = [{ question: 'Preserve me Q1' }];

    await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t2-11-1-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          makePaperInput(1, {
            slug: '2026-partial-boundary',
            questionPaperR2Url: qpUrl,
            previewQuestions: preview,
            answerKeyR2Url:
              'https://files.hodivo.app/papers/upsc-nda/ak-prov.pdf',
            answerKeyHash: sha256Hex('ak-prov'),
            answerKeyStatus: 'PROVISIONAL',
          }),
        ],
      }),
    });

    const updateRes = await fetch(`${api.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t2-11-2-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          {
            examKey: 'upsc-nda',
            slug: '2026-partial-boundary',
            examName: 'UPSC NDA & NA',
            title: 'NDA & NA (I) 2026 Boundary 1',
            year: 2026,
            stageOrPaper: null,
            language: null,
            answerKeyR2Url:
              'https://files.hodivo.app/papers/upsc-nda/ak-final.pdf',
            answerKeyHash: sha256Hex('ak-final'),
            answerKeyStatus: 'FINAL',
          },
        ],
      }),
    });
    assert.equal(updateRes.status, 200);

    const rows = await dualDb.master.findExamPapers({
      examKey: 'upsc-nda',
      slug: '2026-partial-boundary',
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].questionPaperR2Url, qpUrl);
    assert.deepEqual(rows[0].previewQuestions, preview);
    assert.equal(rows[0].stageOrPaper, 'Paper-1');
    assert.equal(rows[0].language, 'English / Hindi');
    assert.equal(rows[0].answerKeyStatus, 'FINAL');
  });

  it('T2-12 (F10): autoCheckEnabled boundary truth table across R2Url and answerKeyStatus combinations', async (t) => {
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
        'idempotency-key': `t2-12-${randomUUID()}`,
      },
      body: JSON.stringify({
        papers: [
          // Case 1: questionPaperR2Url=null, FINAL -> true
          makePaperInput(1, {
            slug: 'case-no-r2-final',
            questionPaperR2Url: null,
            questionPaperHash: null,
            answerKeyStatus: 'FINAL',
            answerKeyR2Url: 'https://files.hodivo.app/papers/ak-1.pdf',
          }),
          // Case 2: questionPaperR2Url=set, PROVISIONAL -> true
          makePaperInput(2, {
            slug: 'case-r2-provisional',
            answerKeyStatus: 'PROVISIONAL',
            answerKeyR2Url: 'https://files.hodivo.app/papers/ak-2.pdf',
          }),
          // Case 3: questionPaperR2Url=set, FINAL -> false
          makePaperInput(3, {
            slug: 'case-r2-final',
            answerKeyStatus: 'FINAL',
            answerKeyR2Url: 'https://files.hodivo.app/papers/ak-3.pdf',
          }),
        ],
      }),
    });
    assert.equal(res.status, 200);

    const rows = await dualDb.master.findExamPapers({ examKey: 'upsc-nda' });
    const bySlug = new Map(rows.map((r) => [String(r.slug), r]));
    assert.equal(bySlug.get('case-no-r2-final')?.autoCheckEnabled, true);
    assert.equal(bySlug.get('case-r2-provisional')?.autoCheckEnabled, true);
    assert.equal(bySlug.get('case-r2-final')?.autoCheckEnabled, false);
  });

  it('T2-13 (F11): POST /api/admin/import-jobs isolates oversized (>128) or control-char examKey while valid sibling saves', async (t) => {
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
        'idempotency-key': `t2-13-${randomUUID()}`,
      },
      body: JSON.stringify({
        bundles: [
          makeJobBundle(1, { examKey: 'x'.repeat(129) }),
          makeJobBundle(2, { examKey: 'upsc\nnda' }),
          makeJobBundle(3, { examKey: 'upsc-nda' }),
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      succeeded: number;
      failed: number;
      items: Array<{ status: string }>;
    };
    assert.equal(body.succeeded, 1);
    assert.equal(body.failed, 2);
    assert.equal(body.items[0].status, 'FAILED');
    assert.equal(body.items[1].status, 'FAILED');
    assert.equal(body.items[2].status, 'SUCCEEDED');

    const posts = await dualDb.masterDb.post.findMany();
    assert.equal(posts.length, 1);
    assert.equal(posts[0].examKey, 'upsc-nda');
  });

  it('T2-14 (F11): POST /api/admin/import-jobs with examKey: null on existing post preserves stored examKey', async (t) => {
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
        'idempotency-key': `t2-14-1-${randomUUID()}`,
      },
      body: JSON.stringify({
        bundles: [makeJobBundle(14, { examKey: 'ssc-cgl' })],
      }),
    });
    assert.equal(first.status, 200);
    const postId = (
      (await first.json()) as { items: Array<{ postId: string }> }
    ).items[0].postId;

    const second = await fetch(`${api.url}/api/admin/import-jobs`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${api.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t2-14-2-${randomUUID()}`,
      },
      body: JSON.stringify({
        bundles: [makeJobBundle(14, { examKey: null })],
      }),
    });
    assert.equal(second.status, 200);

    const posts = await dualDb.masterDb.post.findMany({
      where: { id: postId },
    });
    assert.equal(posts.length, 1);
    assert.equal(posts[0].examKey, 'ssc-cgl');
  });

  it('T2-15 (F12): slugifySegment handles empty, punctuation-only, emoji-only, and maxLength word/hard truncation', () => {
    assert.equal(slugifySegment(''), '');
    assert.equal(slugifySegment('---'), '');
    assert.equal(slugifySegment('🔥🔥🔥'), '');
    assert.equal(slugifySegment('🔥🔥🔥', { fallback: 'paper' }), 'paper');

    // Without dashes/spaces -> hard cut at maxLength
    assert.equal(
      slugifySegment('a'.repeat(40), { maxLength: 24 }),
      'a'.repeat(24),
    );
    // With dashes -> cuts cleanly at word boundary when lastDash >= minWordCut
    assert.equal(
      slugifySegment('upsc-nda-mathematics-paper-one-2026', { maxLength: 24 }),
      'upsc-nda-mathematics',
    );
  });

  it('T2-16 (F14): GET /api/papers/:examKey returns 404 on unknown examKey, 400 on invalid examKey, and 414 on >128 char param', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    assert.equal(
      (await fetch(`${api.url}/api/papers/unknown-exam-xyz`)).status,
      404,
    );
    assert.equal((await fetch(`${api.url}/api/papers/bad%20key`)).status, 400);
    assert.equal((await fetch(`${api.url}/api/papers/UPPERCASE`)).status, 400);
    assert.equal(
      (await fetch(`${api.url}/api/papers/${'a'.repeat(129)}`)).status,
      414,
    );
  });

  it('T2-17 (F14): GET /api/papers/:examKey returns 404 when hub has only unpublished papers and 0 posts', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    await dualDb.slaveDb.examPaper.create({
      data: {
        examKey: 'secret-exam',
        slug: '2026-secret-paper',
        examName: 'Secret Exam',
        title: 'Secret Draft Paper',
        year: 2026,
        isPublished: false,
      },
    });

    const res = await fetch(`${api.url}/api/papers/secret-exam`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Not Found' });
  });

  it('T2-18 (F15): GET /api/papers/:examKey/:slug returns 404 for unpublished/wrong examKey and 405 + Allow: GET for non-GET', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    await dualDb.slaveDb.examPaper.createMany({
      data: [
        {
          examKey: 'upsc-nda',
          slug: 'paper-published',
          examName: 'UPSC NDA',
          title: 'Published Paper',
          year: 2026,
          isPublished: true,
        },
        {
          examKey: 'upsc-nda',
          slug: 'paper-unpublished',
          examName: 'UPSC NDA',
          title: 'Unpublished Paper',
          year: 2026,
          isPublished: false,
        },
      ],
    });

    assert.equal(
      (await fetch(`${api.url}/api/papers/upsc-nda/paper-unpublished`)).status,
      404,
    );
    assert.equal(
      (await fetch(`${api.url}/api/papers/ssc-cgl/paper-published`)).status,
      404,
    );

    for (const method of ['POST', 'DELETE'] as const) {
      const res = await fetch(
        `${api.url}/api/papers/upsc-nda/paper-published`,
        { method },
      );
      assert.equal(res.status, 405);
      assert.equal(res.headers.get('allow'), 'GET');
    }
  });

  it('T2-19 (F13, F16): non-GET methods on /api/papers, /api/papers/:examKey, and /api/jobs/:id return 405 with Allow: GET', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    for (const path of [
      '/api/papers',
      '/api/papers/upsc-nda',
      '/api/jobs/job-1',
    ]) {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        const res = await fetch(`${api.url}${path}`, { method });
        assert.equal(res.status, 405, `${method} ${path} expected 405`);
        assert.equal(res.headers.get('allow'), 'GET');
      }
    }
  });

  it('T2-20 (F13, F14, F15): storage failure on prismaRead returns 503 safe error without leaking DB credentials', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const secretSlaveUrl =
      'postgresql://aptus:super-secret-db-password@127.0.0.1:1/dead';
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: secretSlaveUrl,
    });
    t.after(() => api.close());

    for (const path of [
      '/api/papers',
      '/api/papers/upsc-nda',
      '/api/papers/upsc-nda/2026-nda-1',
    ]) {
      const res = await fetch(`${api.url}${path}`);
      assert.equal(res.status, 503);
      const text = await res.text();
      assert.ok(!text.includes('super-secret-db-password'));
      assert.ok(!text.includes('postgresql://'));
      assert.ok(!text.includes('127.0.0.1:1'));
    }
  });

  it('T2-21 (F7): Redis GET latency > 150ms and malformed cached JSON fall back to prismaRead with 200 OK', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    await dualDb.slaveDb.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2026-nda-redis-resilience',
        examName: 'UPSC NDA & NA',
        title: 'NDA 2026 Redis Resilience',
        year: 2026,
        isPublished: true,
      },
    });

    // Part A: Malformed JSON in Redis triggers cache-miss fallback to prismaRead.
    const kvRedis = await startMockKvRedisServer();
    t.after(() => kvRedis.close());
    const apiWarm = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      jobsRedisUrl: kvRedis.url,
    });
    t.after(() => apiWarm.close());

    const warmRes = await fetch(`${apiWarm.url}/api/papers`);
    assert.equal(warmRes.status, 200);

    const redisClient = createClient({ url: kvRedis.url });
    redisClient.on('error', () => {});
    await redisClient.connect();
    t.after(() => redisClient.destroy());

    const keys = await redisClient.keys('hodivo:papers:*');
    assert.ok(keys.length > 0, 'Expected hodivo:papers:* keys after warm read');
    for (const k of keys) {
      await redisClient.set(k, '{broken-json');
    }

    const malformedRes = await fetch(`${apiWarm.url}/api/papers`);
    assert.equal(malformedRes.status, 200);
    const malformedBody = (await malformedRes.json()) as {
      hubs: Array<{ examKey: string }>;
    };
    assert.equal(malformedBody.hubs[0].examKey, 'upsc-nda');

    // Part B: 800ms Redis GET stall exceeds 150ms withDeadline -> completes cleanly via prismaRead < 600ms.
    const slowProxy = await startRespInterceptProxy(
      kvRedis.port,
      async (chunk) => {
        if (/\r\nget\r\n/i.test(chunk.toString('utf8'))) {
          await delay(800);
        }
      },
    );
    t.after(() => slowProxy.close());

    const apiSlow = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      jobsRedisUrl: slowProxy.url,
    });
    t.after(() => apiSlow.close());

    const startedAt = Date.now();
    const slowRes = await fetch(`${apiSlow.url}/api/papers`);
    const elapsedMs = Date.now() - startedAt;
    assert.equal(slowRes.status, 200);
    assert.ok(
      elapsedMs < 650,
      `Expected 150ms Redis deadline fallback to finish under 650ms, took ${elapsedMs}ms`,
    );
    const slowBody = (await slowRes.json()) as {
      hubs: Array<{ examKey: string }>;
    };
    assert.equal(slowBody.hubs[0].examKey, 'upsc-nda');
  });

  it('T2-22 (F7): concurrent revision bump during slow DB load prevents stale cache fill under old/new revision', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const kvRedis = await startMockKvRedisServer();
    t.after(() => kvRedis.close());

    await dualDb.slaveDb.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2026-nda-stale-guard',
        examName: 'UPSC NDA & NA',
        title: 'Paper v1',
        year: 2026,
        isPublished: true,
      },
    });

    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      jobsRedisUrl: kvRedis.url,
    });
    t.after(() => api.close());

    const revBefore = await dualDb.slave.findCacheRevision();
    assert.ok(revBefore);

    // Hold ACCESS EXCLUSIVE lock on ExamPaper so GET /api/papers/upsc-nda reads revBefore,
    // misses Redis, and blocks before reading ExamPaper while we commit Paper v2 (bumping revision).
    await dualDb.slave.client.query('BEGIN');
    let committed = false;
    try {
      await dualDb.slave.client.query(
        'LOCK TABLE "ExamPaper" IN ACCESS EXCLUSIVE MODE',
      );

      const inFlight = fetch(`${api.url}/api/papers/upsc-nda`);
      await delay(120);

      await dualDb.slave.client.query(
        'UPDATE "ExamPaper" SET "title" = $1 WHERE "slug" = $2',
        ['Paper v2', '2026-nda-stale-guard'],
      );
      await dualDb.slave.client.query('COMMIT');
      committed = true;

      const res = await inFlight;
      assert.equal(res.status, 200);
    } finally {
      if (!committed) {
        await dualDb.slave.client.query('ROLLBACK').catch(() => {});
      }
    }

    const revAfter = await dualDb.slave.findCacheRevision();
    assert.notEqual(revAfter, revBefore);

    const redisClient = createClient({ url: kvRedis.url });
    redisClient.on('error', () => {});
    await redisClient.connect();
    t.after(() => redisClient.destroy());

    const keysAfterRace = await redisClient.keys('hodivo:papers:*');
    for (const key of keysAfterRace) {
      const value = await redisClient.get(key);
      if (value) {
        assert.ok(
          !value.includes('Paper v1'),
          `Stale Paper v1 was written to cache key ${key}`,
        );
      }
    }

    const freshRes = await fetch(`${api.url}/api/papers/upsc-nda`);
    assert.equal(freshRes.status, 200);
    const freshBody = (await freshRes.json()) as {
      papers: Array<{ title: string }>;
    };
    assert.equal(freshBody.papers[0].title, 'Paper v2');
  });

  it('T2-23 (F6): POST /api/admin/sync/retry rejects unauthenticated requests and invalid limit/body shapes', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const api = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
    });
    t.after(() => api.close());

    const unauth = await fetch(`${api.url}/api/admin/sync/retry`, {
      method: 'POST',
    });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.headers.get('cache-control'), 'no-store');

    for (const badBody of [
      { limit: 0 },
      { limit: 501 },
      { limit: 1.5 },
      { limit: '10' },
      ['not-an-object'],
    ]) {
      const res = await fetch(`${api.url}/api/admin/sync/retry`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${api.ingestToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(badBody),
      });
      assert.equal(res.status, 400);
    }
  });

  it('T2-24 (F6): POST /api/admin/sync/retry during Redis dropOnExec returns 503 pending_retry and keeps EXAM_PAPER outbox PENDING', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const syncRedis = await startMockKvRedisServer();
    t.after(() => syncRedis.close());

    // Simulate Redis outage during import so EXAM_PAPER outbox starts PENDING.
    const apiDown = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: 'redis://127.0.0.1:1',
    });
    t.after(() => apiDown.close());

    const importRes = await fetch(`${apiDown.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiDown.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t2-24-${randomUUID()}`,
      },
      body: JSON.stringify({ papers: [makePaperInput(1)] }),
    });
    assert.equal(importRes.status, 200);
    const paperId = (
      (await importRes.json()) as { items: Array<{ paperId: string }> }
    ).items[0].paperId;

    syncRedis.setDropOnExec(true);
    const apiUncertain = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: syncRedis.url,
    });
    t.after(() => apiUncertain.close());

    const retryRes = await fetch(`${apiUncertain.url}/api/admin/sync/retry`, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiUncertain.ingestToken}` },
    });
    assert.equal(retryRes.status, 503);
    const retryBody = (await retryRes.json()) as {
      status: string;
      synced: boolean;
      markedSent: number;
      remainingPending: number;
    };
    assert.equal(retryBody.status, 'pending_retry');
    assert.equal(retryBody.synced, false);
    assert.equal(retryBody.markedSent, 0);
    assert.equal(retryBody.remainingPending, 1);

    const rows = await dualDb.master.findSyncOutbox({
      entityType: 'EXAM_PAPER',
      entityId: paperId,
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'PENDING');
  });

  it('T2-25 (F4, F6): concurrent EXAM_PAPER outbox insert during in-flight publishPendingOutbox stays PENDING while earlier row becomes SENT', async (t) => {
    const dualDb = await createDualDbSchemas(t);
    const syncRedis = await startMockKvRedisServer();
    t.after(() => syncRedis.close());

    const apiDown = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: 'redis://127.0.0.1:1',
    });
    t.after(() => apiDown.close());

    const importRes = await fetch(`${apiDown.url}/api/admin/import-papers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiDown.ingestToken}`,
        'content-type': 'application/json',
        'idempotency-key': `t2-25-${randomUUID()}`,
      },
      body: JSON.stringify({ papers: [makePaperInput(1)] }),
    });
    assert.equal(importRes.status, 200);
    const paperId = (
      (await importRes.json()) as { items: Array<{ paperId: string }> }
    ).items[0].paperId;

    let concurrentInserted = false;
    let concurrentOutboxId = '';
    const execProxy = await startRespInterceptProxy(
      syncRedis.port,
      async (chunk) => {
        if (
          !concurrentInserted &&
          /\r\nexec\r\n/i.test(chunk.toString('utf8'))
        ) {
          concurrentInserted = true;
          const created = await dualDb.masterDb.syncOutbox.create({
            data: {
              entityType: 'EXAM_PAPER',
              entityId: paperId,
              status: 'PENDING',
            },
          });
          concurrentOutboxId = created.id;
        }
      },
    );
    t.after(() => execProxy.close());

    const apiProxy = await startBackendApiServer({
      masterUrl: dualDb.masterUrl,
      slaveUrl: dualDb.slaveUrl,
      syncRedisUrl: execProxy.url,
    });
    t.after(() => apiProxy.close());

    const retryRes = await fetch(`${apiProxy.url}/api/admin/sync/retry`, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiProxy.ingestToken}` },
    });
    assert.equal(retryRes.status, 200);
    const retryBody = (await retryRes.json()) as {
      synced: boolean;
      selected: number;
      markedSent: number;
      remainingPending: number;
    };
    assert.equal(retryBody.synced, true);
    assert.equal(retryBody.selected, 1);
    assert.equal(retryBody.markedSent, 1);
    assert.equal(retryBody.remainingPending, 1);

    const rows = await dualDb.master.findSyncOutbox({
      entityType: 'EXAM_PAPER',
      entityId: paperId,
    });
    assert.equal(rows.length, 2);
    const firstRow = rows.find((r) => r.id !== concurrentOutboxId);
    const secondRow = rows.find((r) => r.id === concurrentOutboxId);
    assert.ok(firstRow && secondRow);
    assert.equal(firstRow.status, 'SENT');
    assert.ok(firstRow.sentAt !== null);
    assert.equal(secondRow.status, 'PENDING');
    assert.equal(secondRow.sentAt, null);
  });
});

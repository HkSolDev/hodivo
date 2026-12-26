import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCliCommand } from './helpers/e2e-env.js';
import {
  createPdfToolSpyDir,
  createSyntheticPdf,
  detectPdfTools,
} from './helpers/pdf-fixtures.js';
import {
  startRangeAndR2Server,
  type RangeR2ServerHandle,
} from './helpers/range-r2-server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

const TEST_INGEST_TOKEN = 'e2e-papers-ingest-token-0123456789abcdef';
const TEST_R2_BUCKET = 'hodivo-files-test';
const TEST_R2_ACCESS_KEY_ID = 'e2e-r2-access-key';
const TEST_R2_SECRET_ACCESS_KEY = 'e2e-r2-secret-key-0123456789';

interface R2CorsRule {
  AllowedOrigins: string[];
  AllowedMethods: string[];
  AllowedHeaders: string[];
  ExposeHeaders: string[];
}

interface RecordedImportPost {
  authorization: string | null;
  idempotencyKey: string | null;
  contentType: string | null;
  body: Record<string, unknown>;
  papers: Array<Record<string, unknown>>;
}

interface MockImportApiHandle {
  baseUrl: string;
  posts: RecordedImportPost[];
  storedBySlug: Map<string, Record<string, unknown>>;
  close: () => Promise<void>;
}

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function createTempWorkDir(t: TestContext, prefix = 'aptus-e2e-r2-'): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function buildR2CliEnv(
  r2: RangeR2ServerHandle,
  extra: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  return {
    INGEST_TOKEN: TEST_INGEST_TOKEN,
    R2_ENDPOINT: r2.r2Endpoint,
    R2_BUCKET: TEST_R2_BUCKET,
    R2_ACCESS_KEY_ID: TEST_R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: TEST_R2_SECRET_ACCESS_KEY,
    R2_REGION: 'auto',
    R2_PUBLIC_BASE_URL: 'https://files.hodivo.app',
    R2_PUBLIC_URL: 'https://files.hodivo.app',
    ...extra,
  };
}

async function readJsonBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(
      typeof chunk === 'string'
        ? Buffer.from(chunk, 'utf8')
        : Buffer.from(chunk),
    );
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(
  response: ServerResponse,
  status: number,
  payload: unknown,
): void {
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(payload));
}

async function startMockPapersApiServer(
  t: TestContext,
): Promise<MockImportApiHandle> {
  const posts: RecordedImportPost[] = [];
  const storedBySlug = new Map<string, Record<string, unknown>>();
  const seenIdempotencyKeys = new Map<string, Record<string, unknown>>();

  const server = createServer(async (request, response) => {
    const method = (request.method ?? 'GET').toUpperCase();
    const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');

    if (
      method === 'POST' &&
      requestUrl.pathname === '/api/admin/import-papers'
    ) {
      const auth = request.headers.authorization ?? null;
      if (auth !== `Bearer ${TEST_INGEST_TOKEN}`) {
        sendJson(response, 401, { error: 'Unauthorized' });
        return;
      }
      const rawIdem = request.headers['idempotency-key'];
      const idempotencyKey =
        typeof rawIdem === 'string' ? rawIdem.trim() : null;
      if (!idempotencyKey || !/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey)) {
        sendJson(response, 400, {
          error: 'Invalid or missing Idempotency-Key.',
        });
        return;
      }

      const rawBody = await readJsonBody(request);
      const parsed = JSON.parse(rawBody) as Record<string, unknown>;
      const papersRaw = Array.isArray(parsed.papers)
        ? parsed.papers
        : Array.isArray(parsed.items)
          ? parsed.items
          : [];
      const papers = papersRaw.filter(
        (entry): entry is Record<string, unknown> =>
          Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry),
      );

      posts.push({
        authorization: auth,
        idempotencyKey,
        contentType:
          typeof request.headers['content-type'] === 'string'
            ? request.headers['content-type']
            : null,
        body: parsed,
        papers,
      });

      const previousResponse = seenIdempotencyKeys.get(idempotencyKey);
      if (previousResponse) {
        sendJson(response, 200, { ...previousResponse, replayed: true });
        return;
      }

      const items = papers.map((paper, itemIndex) => {
        const examKey = String(paper.examKey ?? 'unknown-exam');
        const slug = String(paper.slug ?? `paper-${itemIndex}`);
        const compositeKey = `${examKey}/${slug}`;
        const existing = storedBySlug.get(compositeKey);
        const sameQpHash =
          existing &&
          paper.questionPaperHash !== undefined &&
          existing.questionPaperHash === paper.questionPaperHash;
        const sameAkHash =
          existing &&
          (paper.answerKeyHash === undefined ||
            existing.answerKeyHash === paper.answerKeyHash);

        let action: 'created' | 'updated' | 'skipped' = 'created';
        if (existing) {
          action = sameQpHash && sameAkHash ? 'skipped' : 'updated';
        }
        storedBySlug.set(compositeKey, { ...existing, ...paper });

        return {
          itemIndex,
          status: 'SUCCEEDED',
          action,
          paperId: `paper-${itemIndex + 1}`,
          examKey,
          slug,
        };
      });

      const result = {
        batchId: `batch-${posts.length}`,
        idempotencyKey,
        replayed: false,
        totalItems: papers.length,
        succeeded: items.length,
        failed: 0,
        items,
      };
      seenIdempotencyKeys.set(idempotencyKey, result);
      sendJson(response, 200, result);
      return;
    }

    if (method === 'GET' && requestUrl.pathname.startsWith('/api/papers/')) {
      const parts = requestUrl.pathname
        .slice('/api/papers/'.length)
        .split('/')
        .filter(Boolean);
      if (parts.length === 2) {
        const stored = storedBySlug.get(`${parts[0]}/${parts[1]}`);
        if (stored) {
          sendJson(response, 200, { paper: stored, relatedJobs: [] });
          return;
        }
      }
      sendJson(response, 404, { error: 'Not Found' });
      return;
    }

    sendJson(response, 404, { error: 'Not Found' });
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  const close = async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  };
  t.after(close);

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    posts,
    storedBySlug,
    close,
  };
}

function makePaperJsonEntry(
  index: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    examKey: 'upsc-nda',
    slug: `2026-nda-${index}-mathematics`,
    examName: 'UPSC NDA & NA',
    title: `NDA & NA (I) 2026 Mathematics Set ${index}`,
    year: 2026,
    stageOrPaper: 'Paper-I Mathematics',
    language: 'English / Hindi',
    questionCount: 120,
    durationMinutes: 150,
    maxMarks: 300,
    questionPaperOfficialUrl: `https://www.upsc.gov.in/uploads/nda-2026-${index}.pdf`,
    answerKeyStatus: 'NONE',
    previewQuestions: [
      `Question 1 (Set ${index}): Find the determinant of the 3x3 matrix.`,
      `Question 2 (Set ${index}): Evaluate the definite integral from 0 to pi/2.`,
    ],
    ...overrides,
  };
}

describe('Tier 1 — Area D: R2 CORS, Smart PDF Compression & Import CLI (F17–F20)', () => {
  it('T1-26 (F17): deployment/r2-cors.json parses cleanly and contains required files.hodivo.app CORS rules', async () => {
    const corsPath = path.join(REPO_ROOT, 'deployment', 'r2-cors.json');
    const raw = await readFile(corsPath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;

    assert.ok(Array.isArray(parsed), 'r2-cors.json must be a JSON array');
    assert.ok(
      parsed.length >= 1,
      'r2-cors.json must contain at least one rule',
    );

    const rules = parsed as R2CorsRule[];
    const rule = rules.find(
      (candidate) =>
        Array.isArray(candidate.AllowedOrigins) &&
        candidate.AllowedOrigins.includes('https://hodivo.app'),
    );
    assert.ok(rule, 'r2-cors.json must include a rule for https://hodivo.app');

    assert.ok(rule.AllowedOrigins.includes('https://hodivo.app'));
    assert.ok(rule.AllowedOrigins.includes('http://localhost:3000'));
    assert.ok(!rule.AllowedOrigins.includes('*'));

    assert.ok(rule.AllowedMethods.includes('GET'));
    assert.ok(rule.AllowedMethods.includes('HEAD'));
    assert.ok(!rule.AllowedMethods.includes('PUT'));
    assert.ok(!rule.AllowedMethods.includes('DELETE'));

    assert.ok(rule.AllowedHeaders.includes('Range'));
    assert.ok(rule.AllowedHeaders.includes('Content-Type'));

    assert.ok(rule.ExposeHeaders.includes('Content-Length'));
    assert.ok(rule.ExposeHeaders.includes('Content-Range'));
    assert.ok(rule.ExposeHeaders.includes('Accept-Ranges'));
    assert.ok(rule.ExposeHeaders.includes('ETag'));
  });

  it('T1-27 (F17): Local R2 Range server responds to OPTIONS preflight & GET Range: bytes=0-1023 with CORS headers', async (t) => {
    const r2 = await startRangeAndR2Server({ bucket: TEST_R2_BUCKET });
    t.after(() => r2.close());

    const pdf = createSyntheticPdf({ pageCount: 3, targetMinBytes: 8192 });
    const key = 'papers/upsc-nda/2026-nda-1.pdf';
    r2.registerPdf(key, pdf, 'application/pdf');

    const preflight = await fetch(`${r2.baseUrl}/${key}`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://hodivo.app',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'Range',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(
      preflight.headers.get('access-control-allow-origin'),
      'https://hodivo.app',
    );
    assert.match(
      preflight.headers.get('access-control-allow-methods') ?? '',
      /GET/,
    );
    assert.match(
      preflight.headers.get('access-control-allow-methods') ?? '',
      /HEAD/,
    );
    assert.match(
      preflight.headers.get('access-control-allow-headers') ?? '',
      /Range/i,
    );
    const expose = preflight.headers.get('access-control-expose-headers') ?? '';
    for (const headerName of [
      'Content-Length',
      'Content-Range',
      'Accept-Ranges',
      'ETag',
    ]) {
      assert.ok(
        expose.toLowerCase().includes(headerName.toLowerCase()),
        `ExposeHeaders missing ${headerName}: ${expose}`,
      );
    }

    const rangeRes = await fetch(`${r2.baseUrl}/${key}`, {
      method: 'GET',
      headers: {
        Origin: 'https://hodivo.app',
        Range: 'bytes=0-1023',
      },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(
      rangeRes.headers.get('content-range'),
      `bytes 0-1023/${pdf.length}`,
    );
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(
      rangeRes.headers.get('access-control-allow-origin'),
      'https://hodivo.app',
    );

    const slice = Buffer.from(await rangeRes.arrayBuffer());
    assert.equal(slice.length, 1024);
    assert.ok(slice.equals(pdf.subarray(0, 1024)));
  });

  it('T1-28 (F18): Smart compression on < 2 MB PDF runs qpdf --linearize and qpdf --check only', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const smallPdfPath = path.join(workDir, 'answer-key-small.pdf');
    writeFileSync(
      smallPdfPath,
      createSyntheticPdf({ pageCount: 2, targetMinBytes: 64_000 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(28, {
            questionPaperPath: smallPdfPath,
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const invocations = spy.getInvocations();
    const qpdfCalls = invocations.filter((call) => call.tool === 'qpdf');
    const ocrCalls = invocations.filter((call) => call.tool === 'ocrmypdf');
    const gsCalls = invocations.filter((call) => call.tool === 'gs');

    assert.ok(
      qpdfCalls.some((call) => call.args.includes('--linearize')),
      'Expected qpdf --linearize to be invoked for < 2 MB PDF',
    );
    assert.ok(
      qpdfCalls.some((call) => call.args.includes('--check')),
      'Expected qpdf --check to verify linearized output',
    );
    assert.equal(ocrCalls.length, 0, 'ocrmypdf must NOT run on < 2 MB PDF');
    assert.equal(gsCalls.length, 0, 'gs must NOT run on < 2 MB PDF');
  });

  it('T1-29 (F18): Smart compression on >= 2 MB B&W PDF runs ocrmypdf --optimize 3 --jbig2-lossless + qpdf --linearize', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const largePdfPath = path.join(workDir, 'bw-paper-large.pdf');
    writeFileSync(
      largePdfPath,
      createSyntheticPdf({ pageCount: 3, targetMinBytes: 2_200_000 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(29, {
            questionPaperPath: largePdfPath,
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const invocations = spy.getInvocations();
    const ocrCalls = invocations.filter((call) => call.tool === 'ocrmypdf');
    const qpdfCalls = invocations.filter((call) => call.tool === 'qpdf');
    const gsCalls = invocations.filter((call) => call.tool === 'gs');

    assert.ok(
      ocrCalls.length >= 1,
      'Expected ocrmypdf to run on >= 2 MB B&W PDF',
    );
    const ocrOptimizeCall = ocrCalls.find((call) =>
      call.args.includes('--optimize'),
    );
    assert.ok(ocrOptimizeCall, 'Expected ocrmypdf --optimize invocation');
    const ocrArgs = ocrOptimizeCall.args;
    const optIndex = ocrArgs.indexOf('--optimize');
    assert.ok(optIndex !== -1 && ocrArgs[optIndex + 1] === '3');
    assert.ok(ocrArgs.includes('--jbig2-lossless'));
    for (const call of invocations) {
      assert.ok(
        !call.args.some((arg) => /lossy/i.test(arg)),
        `Forbidden lossy flag detected: ${call.args.join(' ')}`,
      );
    }

    assert.ok(qpdfCalls.some((call) => call.args.includes('--linearize')));
    assert.ok(qpdfCalls.some((call) => call.args.includes('--check')));
    assert.equal(gsCalls.length, 0, 'gs must NOT run in default B&W mode');
  });

  it('T1-30 (F18): Smart compression on >= 2 MB PDF with --color runs gs -dPDFSETTINGS=/ebook + qpdf --linearize', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const largePdfPath = path.join(workDir, 'color-paper-large.pdf');
    writeFileSync(
      largePdfPath,
      createSyntheticPdf({ pageCount: 3, targetMinBytes: 2_200_000 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(30, {
            questionPaperPath: largePdfPath,
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl, '--color'],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const invocations = spy.getInvocations();
    const gsCalls = invocations.filter((call) => call.tool === 'gs');
    const ocrCalls = invocations.filter((call) => call.tool === 'ocrmypdf');
    const qpdfCalls = invocations.filter((call) => call.tool === 'qpdf');

    assert.ok(
      gsCalls.length >= 1,
      'Expected Ghostscript to run in --color mode',
    );
    assert.ok(gsCalls[0].args.includes('-sDEVICE=pdfwrite'));
    assert.ok(gsCalls[0].args.includes('-dPDFSETTINGS=/ebook'));
    assert.equal(
      ocrCalls.length,
      0,
      'ocrmypdf must be skipped in --color mode',
    );
    assert.ok(qpdfCalls.some((call) => call.args.includes('--linearize')));
    assert.ok(qpdfCalls.some((call) => call.args.includes('--check')));
  });

  it('T1-31 (F18): Smaller-wins guard keeps original PDF when compressed candidate is larger', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    spy.setMode('larger');
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const origBytes = createSyntheticPdf({
      pageCount: 2,
      targetMinBytes: 2_150_000,
    });
    const pdfPath = path.join(workDir, 'already-compact.pdf');
    writeFileSync(pdfPath, origBytes);
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(31, {
            questionPaperPath: pdfPath,
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const putCalls = r2.getPutCalls();
    assert.equal(putCalls.length, 1);
    const storedObj = r2.getObject(putCalls[0].key);
    assert.ok(storedObj, 'Expected uploaded PDF in mock R2');
    assert.equal(
      storedObj.body.length,
      origBytes.length,
      'Smaller-wins guard must keep original size when compressed output is larger',
    );
    assert.ok(storedObj.body.equals(origBytes));
  });

  it('T1-32 (F18): Smaller-wins guard selects compressed output when compressed file is smaller', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    spy.setMode('smaller');
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const origBytes = createSyntheticPdf({
      pageCount: 2,
      targetMinBytes: 2_150_000,
    });
    const pdfPath = path.join(workDir, 'compressible.pdf');
    writeFileSync(pdfPath, origBytes);
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(32, {
            questionPaperPath: pdfPath,
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const putCalls = r2.getPutCalls();
    assert.equal(putCalls.length, 1);
    const storedObj = r2.getObject(putCalls[0].key);
    assert.ok(storedObj, 'Expected uploaded PDF in mock R2');
    assert.ok(
      storedObj.body.length < origBytes.length,
      `Expected smaller compressed PDF (< ${origBytes.length}), got ${storedObj.body.length}`,
    );
  });

  it('T1-33 (F19): SHA-256 digest computed and emitted matches node:crypto lowercase 64-hex', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const pdfBytes = createSyntheticPdf({ pageCount: 1, targetMinBytes: 8192 });
    const pdfPath = path.join(workDir, 'digest-test.pdf');
    writeFileSync(pdfPath, pdfBytes);
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(33, {
            questionPaperPath: pdfPath,
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const putCalls = r2.getPutCalls();
    assert.equal(putCalls.length, 1);
    const storedObj = r2.getObject(putCalls[0].key);
    assert.ok(storedObj);
    const expectedSha = sha256Hex(storedObj.body);

    assert.equal(api.posts.length, 1);
    const sentPaper = api.posts[0].papers[0];
    assert.match(String(sentPaper.questionPaperHash ?? ''), /^[a-f0-9]{64}$/);
    assert.equal(sentPaper.questionPaperHash, expectedSha);
  });

  it('T1-34 (F19): SHA-256 skip check skips compression and R2 upload when hash matches stored hash', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const storedObjects = new Map<
      string,
      { body: Buffer; sha256: string; sourceSha256: string | null }
    >();
    let putCount = 0;
    const statefulR2 = createServer(async (request, response) => {
      const method = (request.method ?? 'GET').toUpperCase();
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const key = url.pathname.replace(/^\/+/, '');
      if (method === 'HEAD') {
        const stored = storedObjects.get(key);
        if (!stored) {
          response.writeHead(404);
          response.end();
          return;
        }
        response.writeHead(200, {
          ETag: `"${stored.sha256.slice(0, 32)}"`,
          'Content-Type': 'application/pdf',
          'Content-Length': String(stored.body.length),
          'x-amz-meta-sha256': stored.sha256,
          ...(stored.sourceSha256
            ? { 'x-amz-meta-source-sha256': stored.sourceSha256 }
            : {}),
        });
        response.end();
        return;
      }
      if (method === 'PUT') {
        putCount += 1;
        const chunks: Buffer[] = [];
        for await (const chunk of request) {
          chunks.push(
            typeof chunk === 'string'
              ? Buffer.from(chunk, 'utf8')
              : Buffer.from(chunk),
          );
        }
        const body = Buffer.concat(chunks);
        const sha = sha256Hex(body);
        const rawSourceSha = request.headers['x-amz-meta-source-sha256'];
        storedObjects.set(key, {
          body,
          sha256: sha,
          sourceSha256: typeof rawSourceSha === 'string' ? rawSourceSha : null,
        });
        response.writeHead(200, { ETag: `"${sha.slice(0, 32)}"` });
        response.end();
        return;
      }
      response.writeHead(404);
      response.end();
    });
    statefulR2.listen(0, '127.0.0.1');
    await once(statefulR2, 'listening');
    const r2Addr = statefulR2.address();
    assert.ok(r2Addr && typeof r2Addr !== 'string');
    t.after(
      () =>
        new Promise<void>((resolve) => {
          statefulR2.close(() => resolve());
        }),
    );
    const r2Endpoint = `http://127.0.0.1:${r2Addr.port}`;
    const api = await startMockPapersApiServer(t);

    const pdfBytes = createSyntheticPdf({
      pageCount: 1,
      targetMinBytes: 16_384,
    });
    const pdfPath = path.join(workDir, 'repeat.pdf');
    writeFileSync(pdfPath, pdfBytes);
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(34, {
            questionPaperPath: pdfPath,
          }),
        ],
      }),
    );

    const cliEnv = {
      INGEST_TOKEN: TEST_INGEST_TOKEN,
      R2_ENDPOINT: r2Endpoint,
      R2_BUCKET: TEST_R2_BUCKET,
      R2_ACCESS_KEY_ID: TEST_R2_ACCESS_KEY_ID,
      R2_SECRET_ACCESS_KEY: TEST_R2_SECRET_ACCESS_KEY,
      R2_REGION: 'auto',
      R2_PUBLIC_BASE_URL: 'https://files.hodivo.app',
      R2_PUBLIC_URL: 'https://files.hodivo.app',
    };

    const first = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(cliEnv),
    );
    assert.equal(first.code, 0, `First run failed: ${first.stderr}`);
    assert.equal(putCount, 1);

    spy.resetInvocations();
    putCount = 0;

    const second = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(cliEnv),
    );
    assert.equal(second.code, 0, `Second run failed: ${second.stderr}`);
    assert.equal(
      putCount,
      0,
      'Expected 0 R2 PUT requests when SHA-256 matches stored hash',
    );
    assert.equal(
      spy.getInvocations().length,
      0,
      'Expected 0 compression invocations when SHA-256 skip triggers first',
    );
  });

  it('T1-35 (F19): R2 SigV4 client signs and uploads PDF via PUT and verifies via HEAD/GET against range-r2-server', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const pdfPath = path.join(workDir, 'sigv4-upload.pdf');
    writeFileSync(
      pdfPath,
      createSyntheticPdf({ pageCount: 2, targetMinBytes: 12_000 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(35, {
            questionPaperPath: pdfPath,
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const putCalls = r2.getPutCalls();
    assert.equal(putCalls.length, 1);
    const put = putCalls[0];
    assert.equal(put.status, 200);
    assert.ok(put.authorization?.startsWith('AWS4-HMAC-SHA256 '));
    assert.ok(
      put.authorization?.includes(`Credential=${TEST_R2_ACCESS_KEY_ID}/`),
    );
    assert.ok(put.authorization?.includes('SignedHeaders='));
    assert.ok(put.authorization?.includes('Signature='));
    assert.match(put.amzDate ?? '', /^\d{8}T\d{6}Z$/);
    assert.ok(put.amzContentSha256);
    assert.equal(put.contentType, 'application/pdf');

    const headRes = await fetch(`${r2.baseUrl}/${put.key}`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);

    const getRes = await fetch(`${r2.baseUrl}/${put.key}`);
    assert.equal(getRes.status, 200);
    const downloaded = Buffer.from(await getRes.arrayBuffer());
    assert.ok(downloaded.subarray(0, 5).equals(Buffer.from('%PDF-')));
  });

  it('T1-36 (F19): Official URL sanitizer preserves valid .gov.in, .nic.in, and files.hodivo.app URLs', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const jsonPath = path.join(workDir, 'official-urls.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(361, {
            questionPaperOfficialUrl:
              'https://www.upsc.gov.in/uploads/nda-2026.pdf',
            answerKeyOfficialUrl: 'https://jkssb.nic.in/Pdf/nda-key.pdf',
            questionPaperR2Url:
              'https://files.hodivo.app/papers/upsc-nda/nda-2026.pdf',
            answerKeyR2Url:
              'https://files.hodivo.app/papers/upsc-nda/nda-key.pdf',
            answerKeyStatus: 'FINAL',
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    assert.equal(api.posts.length, 1);
    const paper = api.posts[0].papers[0];
    assert.equal(
      paper.questionPaperOfficialUrl,
      'https://www.upsc.gov.in/uploads/nda-2026.pdf',
    );
    assert.equal(
      paper.answerKeyOfficialUrl,
      'https://jkssb.nic.in/Pdf/nda-key.pdf',
    );
    assert.equal(
      paper.questionPaperR2Url,
      'https://files.hodivo.app/papers/upsc-nda/nda-2026.pdf',
    );
  });

  it('T1-37 (F20): scripts/import-papers.mjs --dry-run validates input without R2 PUTs or HTTP POSTs', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const pdfPath = path.join(workDir, 'dry-run.pdf');
    writeFileSync(
      pdfPath,
      createSyntheticPdf({ pageCount: 1, targetMinBytes: 8192 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [makePaperJsonEntry(37, { questionPaperPath: pdfPath })],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--dry-run', '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `Dry-run failed: ${res.stderr}\n${res.stdout}`);
    assert.equal(r2.getPutCalls().length, 0);
    assert.equal(api.posts.length, 0);
  });

  it('T1-38 (F20): scripts/import-papers.mjs --http compresses, uploads PDFs to R2, and posts metadata with Auth & Idempotency-Key', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const qpPath = path.join(workDir, 'qp-large.pdf');
    const akPath = path.join(workDir, 'ak-small.pdf');
    writeFileSync(
      qpPath,
      createSyntheticPdf({ pageCount: 3, targetMinBytes: 2_200_000 }),
    );
    writeFileSync(
      akPath,
      createSyntheticPdf({ pageCount: 2, targetMinBytes: 12_000 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(38, {
            questionPaperPath: qpPath,
            answerKeyPath: akPath,
            answerKeyOfficialUrl: 'https://www.upsc.gov.in/uploads/nda-ak.pdf',
            answerKeyStatus: 'FINAL',
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    assert.equal(r2.getPutCalls().length, 2);
    assert.equal(api.posts.length, 1);
    const post = api.posts[0];
    assert.equal(post.authorization, `Bearer ${TEST_INGEST_TOKEN}`);
    assert.match(post.idempotencyKey ?? '', /^[A-Za-z0-9._:-]{1,128}$/);
    const sent = post.papers[0];
    assert.equal(typeof sent.questionPaperR2Url, 'string');
    assert.match(String(sent.questionPaperHash), /^[a-f0-9]{64}$/);
    assert.equal(typeof sent.questionPaperSizeBytes, 'number');
    assert.equal(typeof sent.answerKeyR2Url, 'string');
    assert.match(String(sent.answerKeyHash), /^[a-f0-9]{64}$/);
    assert.equal(typeof sent.answerKeySizeBytes, 'number');
  });

  it('T1-39 (F20): scripts/import-papers.mjs --http --batch-size 2 splits 5 items into 3 batches (2+2+1)', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const papers = [1, 2, 3, 4, 5].map((n) =>
      makePaperJsonEntry(390 + n, {
        questionPaperR2Url: `https://files.hodivo.app/papers/nda-39${n}.pdf`,
        questionPaperHash: sha256Hex(Buffer.from(`paper-${n}`)),
        questionPaperSizeBytes: 500_000 + n,
      }),
    );
    const jsonPath = path.join(workDir, 'five-papers.json');
    writeFileSync(jsonPath, JSON.stringify({ papers }));

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl, '--batch-size', '2'],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    assert.equal(api.posts.length, 3);
    assert.deepEqual(
      api.posts.map((p) => p.papers.length),
      [2, 2, 1],
    );
    const keys = api.posts.map((p) => p.idempotencyKey);
    assert.equal(
      new Set(keys).size,
      3,
      'Each batch needs a distinct Idempotency-Key',
    );
    for (const key of keys) {
      assert.match(key ?? '', /^[A-Za-z0-9._:-]{1,128}$/);
    }
  });

  it('T1-40 (F20): scripts/import-papers.mjs --http --color propagates color flag to compression pipeline', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const colorPdfPath = path.join(workDir, 'color-diagram.pdf');
    writeFileSync(
      colorPdfPath,
      createSyntheticPdf({ pageCount: 2, targetMinBytes: 2_150_000 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [makePaperJsonEntry(40, { questionPaperPath: colorPdfPath })],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl, '--color'],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const invocations = spy.getInvocations();
    assert.ok(
      invocations.some(
        (call) =>
          call.tool === 'gs' && call.args.includes('-dPDFSETTINGS=/ebook'),
      ),
    );
    assert.equal(
      invocations.filter((call) => call.tool === 'ocrmypdf').length,
      0,
    );
    assert.equal(r2.getPutCalls().length, 1);
    assert.equal(api.posts.length, 1);
  });

  it('T1-41 (F20): scripts/import-papers.mjs accepts JSON input from stdin (-)', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const stdinJson = JSON.stringify({
      papers: [
        makePaperJsonEntry(41, {
          questionPaperR2Url: 'https://files.hodivo.app/papers/stdin-41.pdf',
          questionPaperHash: sha256Hex(Buffer.from('stdin-41')),
          questionPaperSizeBytes: 123_456,
        }),
      ],
    });

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      ['-', '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
      stdinJson,
    );
    assert.equal(res.code, 0, `stdin CLI failed: ${res.stderr}\n${res.stdout}`);
    assert.equal(api.posts.length, 1);
    assert.equal(api.posts[0].papers[0].slug, '2026-nda-41-mathematics');
  });

  it('T1-42 (F20): scripts/import-papers.mjs re-run on unchanged PDFs skips R2 upload and triggers backend hash-skip', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const pdfPath = path.join(workDir, 'unchanged.pdf');
    writeFileSync(
      pdfPath,
      createSyntheticPdf({ pageCount: 2, targetMinBytes: 24_000 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [makePaperJsonEntry(42, { questionPaperPath: pdfPath })],
      }),
    );

    const first = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(first.code, 0, `First run failed: ${first.stderr}`);
    assert.equal(r2.getPutCalls().length, 1);

    r2.clearCalls();
    spy.resetInvocations();

    const second = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2)),
    );
    assert.equal(second.code, 0, `Second run failed: ${second.stderr}`);
    assert.equal(r2.getPutCalls().length, 0, 'Expected 0 R2 PUTs on re-run');
  });

  it('T1-43 (F18, F19): Multi-page PDF roundtrip (< 2 MB AK + >= 2 MB QP) uploads to R2 and serves HTTP 206 Range', async (t) => {
    const workDir = createTempWorkDir(t);
    const tools = detectPdfTools();
    let childEnvBase: NodeJS.ProcessEnv = process.env;
    if (!tools.allAvailable) {
      const spy = createPdfToolSpyDir(workDir);
      t.after(() => spy.cleanup());
      childEnvBase = spy.envWithSpyPath(process.env);
    }

    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const qpPath = path.join(workDir, 'roundtrip-qp.pdf');
    const akPath = path.join(workDir, 'roundtrip-ak.pdf');
    writeFileSync(
      qpPath,
      createSyntheticPdf({ pageCount: 4, targetMinBytes: 2_150_000 }),
    );
    writeFileSync(
      akPath,
      createSyntheticPdf({ pageCount: 3, targetMinBytes: 16_000 }),
    );
    const jsonPath = path.join(workDir, 'roundtrip.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(43, {
            questionPaperPath: qpPath,
            answerKeyPath: akPath,
            answerKeyOfficialUrl:
              'https://www.upsc.gov.in/uploads/nda-ak-43.pdf',
            answerKeyStatus: 'FINAL',
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      buildR2CliEnv(r2, { PATH: childEnvBase.PATH ?? process.env.PATH ?? '' }),
    );
    assert.equal(
      res.code,
      0,
      `Roundtrip CLI failed: ${res.stderr}\n${res.stdout}`,
    );

    const putCalls = r2.getPutCalls();
    assert.equal(putCalls.length, 2);

    for (const put of putCalls) {
      const rangeRes = await fetch(`${r2.baseUrl}/${put.key}`, {
        method: 'GET',
        headers: { Range: 'bytes=0-255' },
      });
      assert.equal(rangeRes.status, 206);
      assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
      const chunk = Buffer.from(await rangeRes.arrayBuffer());
      assert.ok(chunk.subarray(0, 5).equals(Buffer.from('%PDF-')));
    }
  });
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { readFile } from 'node:fs/promises';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BLOCKED_AGGREGATOR_HOSTS } from '../../src/lib/researched-jobs-validation.js';
import { runCliCommand } from './helpers/e2e-env.js';
import {
  createPdfToolSpyDir,
  createSyntheticPdf,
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
  papers: Array<Record<string, unknown>>;
}

interface MockApiOptions {
  forcedStatus?: number;
  forcedBody?: Record<string, unknown>;
}

interface MockImportApiHandle {
  baseUrl: string;
  posts: RecordedImportPost[];
  setOverride: (opts: MockApiOptions) => void;
  close: () => Promise<void>;
}

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function assertImportPapersCliExists(): void {
  const scriptPath = path.join(REPO_ROOT, 'scripts', 'import-papers.mjs');
  assert.ok(
    existsSync(scriptPath),
    `Expected M4 CLI script to exist at ${scriptPath}`,
  );
}

function assertCliScriptRan(res: { stderr: string }): void {
  assert.doesNotMatch(
    res.stderr,
    /Cannot find module|ERR_MODULE_NOT_FOUND/,
    'scripts/import-papers.mjs failed to load',
  );
}

function createTempWorkDir(t: TestContext, prefix = 'aptus-e2e-r2-b-'): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

/**
 * Generates a valid synthetic PDF of an exact byte size so the 2,097,151 vs
 * 2,097,152 (2 MiB) compression threshold is tested to the exact byte.
 */
function createExactSizeSyntheticPdf(exactBytes: number): Buffer {
  assert.ok(exactBytes >= 2048, 'exactBytes must be >= 2048');
  const base = createSyntheticPdf({
    pageCount: 1,
    targetMinBytes: exactBytes - 512,
  });
  assert.ok(
    base.length <= exactBytes,
    `Base PDF ${base.length} unexpectedly exceeded target ${exactBytes}`,
  );
  const diff = exactBytes - base.length;
  if (diff === 0) return base;
  const padComment =
    diff === 1
      ? Buffer.from('%', 'binary')
      : Buffer.from(`%${'0'.repeat(diff - 2)}\n`, 'binary');
  const exact = Buffer.concat([base, padComment]);
  assert.equal(exact.length, exactBytes);
  return exact;
}

function buildR2CliEnv(
  r2Endpoint: string,
  extra: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  return {
    INGEST_TOKEN: TEST_INGEST_TOKEN,
    R2_ENDPOINT: r2Endpoint,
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
  let override: MockApiOptions = {};

  const server = createServer(async (request, response) => {
    const method = (request.method ?? 'GET').toUpperCase();
    const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');

    if (
      method === 'POST' &&
      requestUrl.pathname === '/api/admin/import-papers'
    ) {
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
      const rawIdem = request.headers['idempotency-key'];
      posts.push({
        authorization: request.headers.authorization ?? null,
        idempotencyKey: typeof rawIdem === 'string' ? rawIdem.trim() : null,
        papers,
      });

      if (override.forcedStatus !== undefined) {
        sendJson(
          response,
          override.forcedStatus,
          override.forcedBody ?? { error: 'Forced error' },
        );
        return;
      }

      sendJson(response, 200, {
        batchId: `batch-${posts.length}`,
        idempotencyKey:
          typeof rawIdem === 'string' ? rawIdem.trim() : 'mock-key',
        replayed: false,
        totalItems: papers.length,
        succeeded: papers.length,
        failed: 0,
        items: papers.map((paper, itemIndex) => ({
          itemIndex,
          status: 'SUCCEEDED',
          action: 'created',
          paperId: `paper-${itemIndex + 1}`,
          examKey: String(paper.examKey ?? 'unknown'),
          slug: String(paper.slug ?? `slug-${itemIndex}`),
        })),
      });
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
    setOverride(next: MockApiOptions) {
      override = next;
    },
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
    previewQuestions: ['Sample Question 1: Evaluate the series.'],
    ...overrides,
  };
}

describe('Tier 2 — Area D: R2, Compression & CLI Boundary / Negative Tests (F17–F20)', () => {
  it('T2-26 (F18): Exact boundary 2,097,151 bytes (2 MiB - 1 B) PDF uses qpdf --linearize only', async (t) => {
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

    const pdfPath = path.join(workDir, 'below-2mb.pdf');
    writeFileSync(pdfPath, createExactSizeSyntheticPdf(2_097_151));
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [makePaperJsonEntry(226, { questionPaperPath: pdfPath })],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const invocations = spy.getInvocations();
    assert.ok(
      invocations.some(
        (call) => call.tool === 'qpdf' && call.args.includes('--linearize'),
      ),
    );
    assert.equal(
      invocations.filter((call) => call.tool === 'ocrmypdf').length,
      0,
    );
    assert.equal(invocations.filter((call) => call.tool === 'gs').length, 0);
  });

  it('T2-27 (F18): Exact boundary 2,097,152 bytes (2 MiB) PDF uses ocrmypdf --optimize 3 --jbig2-lossless + qpdf --linearize', async (t) => {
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

    const pdfPath = path.join(workDir, 'exact-2mb.pdf');
    writeFileSync(pdfPath, createExactSizeSyntheticPdf(2_097_152));
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [makePaperJsonEntry(227, { questionPaperPath: pdfPath })],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const invocations = spy.getInvocations();
    const ocrCalls = invocations.filter((call) => call.tool === 'ocrmypdf');
    assert.ok(
      ocrCalls.length >= 1,
      '2,097,152 bytes must route to >= 2 MB path',
    );
    const ocrOptimizeCall = ocrCalls.find((call) =>
      call.args.includes('--optimize'),
    );
    assert.ok(ocrOptimizeCall, 'Expected ocrmypdf --optimize invocation');
    const optIdx = ocrOptimizeCall.args.indexOf('--optimize');
    assert.ok(optIdx !== -1 && ocrOptimizeCall.args[optIdx + 1] === '3');
    assert.ok(ocrOptimizeCall.args.includes('--jbig2-lossless'));
    assert.ok(
      invocations.some(
        (call) => call.tool === 'qpdf' && call.args.includes('--linearize'),
      ),
    );
  });

  it('T2-28 (F18): qpdf --check failure rejects loudly with diagnostic error and zero R2/HTTP writes', async (t) => {
    assertImportPapersCliExists();
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    spy.setMode('fail-check');
    t.after(() => spy.cleanup());
    const r2 = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      accessKeyId: TEST_R2_ACCESS_KEY_ID,
      secretAccessKey: TEST_R2_SECRET_ACCESS_KEY,
    });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const pdfPath = path.join(workDir, 'check-fail.pdf');
    writeFileSync(
      pdfPath,
      createSyntheticPdf({ pageCount: 1, targetMinBytes: 8192 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [makePaperJsonEntry(228, { questionPaperPath: pdfPath })],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
    );
    assertCliScriptRan(res);
    assert.notEqual(res.code, 0);
    assert.match(`${res.stderr}\n${res.stdout}`, /lineariz|qpdf|check|fail/i);
    assert.equal(r2.getPutCalls().length, 0);
    assert.equal(api.posts.length, 0);
  });

  it('T2-29 (F18): Smaller-wins boundary retains original bytes when compressed output exceeds original size', async (t) => {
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
    const origSha = sha256Hex(origBytes);
    const pdfPath = path.join(workDir, 'optimal.pdf');
    writeFileSync(pdfPath, origBytes);
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [makePaperJsonEntry(229, { questionPaperPath: pdfPath })],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);

    const puts = r2.getPutCalls();
    assert.equal(puts.length, 1);
    const stored = r2.getObject(puts[0].key);
    assert.ok(stored);
    assert.equal(stored.body.length, origBytes.length);
    assert.equal(stored.sha256, origSha);
  });

  it('T2-30 (F18): Corrupted non-PDF ("NOT A PDF") and 0-byte files fail before invoking compression binaries', async (t) => {
    assertImportPapersCliExists();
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

    const badTextPdf = path.join(workDir, 'corrupt.pdf');
    const zeroBytePdf = path.join(workDir, 'empty.pdf');
    writeFileSync(badTextPdf, 'NOT A PDF');
    writeFileSync(zeroBytePdf, Buffer.alloc(0));

    for (const [idx, badPath] of [
      [2301, badTextPdf],
      [2302, zeroBytePdf],
    ] as const) {
      spy.resetInvocations();
      const jsonPath = path.join(workDir, `bad-${idx}.json`);
      writeFileSync(
        jsonPath,
        JSON.stringify({
          papers: [makePaperJsonEntry(idx, { questionPaperPath: badPath })],
        }),
      );

      const res = await runCliCommand(
        'scripts/import-papers.mjs',
        [jsonPath, '--http', api.baseUrl],
        spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
      );
      assertCliScriptRan(res);
      assert.notEqual(res.code, 0);
      assert.equal(
        spy.getInvocations().length,
        0,
        'Corrupt/empty PDF must fail before spawning qpdf/ocrmypdf/gs',
      );
    }

    assert.equal(r2.getPutCalls().length, 0);
    assert.equal(api.posts.length, 0);
  });

  it('T2-31 (F18): Lossy JBIG2 flags are NEVER passed in any compression path (<2MB, >=2MB B&W, >=2MB --color)', async (t) => {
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

    const smallPath = path.join(workDir, 's.pdf');
    const largeBwPath = path.join(workDir, 'lbw.pdf');
    const largeColorPath = path.join(workDir, 'lcol.pdf');
    writeFileSync(
      smallPath,
      createSyntheticPdf({ pageCount: 1, targetMinBytes: 8192 }),
    );
    writeFileSync(
      largeBwPath,
      createSyntheticPdf({ pageCount: 2, targetMinBytes: 2_150_000 }),
    );
    writeFileSync(
      largeColorPath,
      createSyntheticPdf({ pageCount: 2, targetMinBytes: 2_150_000 }),
    );

    const bwJson = path.join(workDir, 'bw.json');
    writeFileSync(
      bwJson,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(2311, { questionPaperPath: smallPath }),
          makePaperJsonEntry(2312, { questionPaperPath: largeBwPath }),
        ],
      }),
    );
    const bwRes = await runCliCommand(
      'scripts/import-papers.mjs',
      [bwJson, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
    );
    assert.equal(bwRes.code, 0, `B&W CLI failed: ${bwRes.stderr}`);

    const colJson = path.join(workDir, 'col.json');
    writeFileSync(
      colJson,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(2313, { questionPaperPath: largeColorPath }),
        ],
      }),
    );
    const colRes = await runCliCommand(
      'scripts/import-papers.mjs',
      [colJson, '--http', api.baseUrl, '--color'],
      spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
    );
    assert.equal(colRes.code, 0, `Color CLI failed: ${colRes.stderr}`);

    const invocations = spy.getInvocations();
    assert.ok(invocations.length >= 3);
    for (const call of invocations) {
      for (const arg of call.args) {
        assert.ok(
          !/lossy/i.test(arg),
          `Prohibited lossy JBIG2 flag detected on ${call.tool}: ${arg}`,
        );
      }
    }
  });

  it('T2-32 (F19): All 16 BLOCKED_AGGREGATOR_HOSTS are rejected in paper official URLs with 0 R2/HTTP writes', async (t) => {
    assertImportPapersCliExists();
    assert.equal(BLOCKED_AGGREGATOR_HOSTS.length, 16);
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

    const papers = BLOCKED_AGGREGATOR_HOSTS.map((host, idx) => {
      const domain = host.includes('.') ? host : `${host}.com`;
      return makePaperJsonEntry(2320 + idx, {
        questionPaperOfficialUrl: `https://www.${domain}/uploads/paper-${idx}.pdf`,
        answerKeyOfficialUrl: `https://${domain}/uploads/key-${idx}.pdf`,
      });
    });
    const jsonPath = path.join(workDir, 'aggregators.json');
    writeFileSync(jsonPath, JSON.stringify({ papers }));

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
    );
    assertCliScriptRan(res);
    assert.notEqual(res.code, 0);
    assert.equal(r2.getPutCalls().length, 0);
    for (const post of api.posts) {
      for (const item of post.papers) {
        const qpUrl = String(item.questionPaperOfficialUrl ?? '').toLowerCase();
        const akUrl = String(item.answerKeyOfficialUrl ?? '').toLowerCase();
        for (const host of BLOCKED_AGGREGATOR_HOSTS) {
          assert.ok(
            !qpUrl.includes(host),
            `Aggregator leaked in QP URL: ${qpUrl}`,
          );
          assert.ok(
            !akUrl.includes(host),
            `Aggregator leaked in AK URL: ${akUrl}`,
          );
        }
      }
    }
  });

  it('T2-33 (F19): Non-HTTP(S), credentialed (user:pass@), and malformed URLs are rejected cleanly', async (t) => {
    assertImportPapersCliExists();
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

    const badUrls = [
      'javascript:alert(1)',
      'ftp://ftp.upsc.gov.in/paper.pdf',
      'https://admin:secret@upsc.gov.in/paper.pdf',
      'not-a-valid-url',
    ];
    const jsonPath = path.join(workDir, 'bad-urls.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: badUrls.map((badUrl, idx) =>
          makePaperJsonEntry(2330 + idx, { questionPaperOfficialUrl: badUrl }),
        ),
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
    );
    assertCliScriptRan(res);
    assert.notEqual(res.code, 0);
    assert.equal(r2.getPutCalls().length, 0);
    for (const post of api.posts) {
      for (const item of post.papers) {
        assert.ok(
          !badUrls.includes(String(item.questionPaperOfficialUrl ?? '')),
          'Invalid URL must never be forwarded to /api/admin/import-papers',
        );
      }
    }
  });

  it('T2-34 (F19): R2 PUT returning 403 Forbidden or 500 Internal Server Error fails loudly without calling import-papers', async (t) => {
    assertImportPapersCliExists();
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    t.after(() => spy.cleanup());
    const api = await startMockPapersApiServer(t);

    let r2Status = 403;
    let putAttempts = 0;
    const failingR2 = createServer((request, response) => {
      const method = (request.method ?? 'GET').toUpperCase();
      if (method === 'HEAD') {
        response.writeHead(404);
        response.end();
        return;
      }
      if (method === 'PUT') {
        putAttempts += 1;
        request.resume();
        request.once('end', () => {
          response.writeHead(r2Status, { 'Content-Type': 'application/xml' });
          response.end(`<Error><Code>Simulated${r2Status}</Code></Error>`);
        });
        return;
      }
      response.writeHead(404);
      response.end();
    });
    failingR2.listen(0, '127.0.0.1');
    await once(failingR2, 'listening');
    const addr = failingR2.address();
    assert.ok(addr && typeof addr !== 'string');
    t.after(
      () =>
        new Promise<void>((resolve) => {
          failingR2.close(() => resolve());
        }),
    );
    const endpoint = `http://127.0.0.1:${addr.port}`;

    const pdfPath = path.join(workDir, 'upload-fail.pdf');
    writeFileSync(
      pdfPath,
      createSyntheticPdf({ pageCount: 1, targetMinBytes: 8192 }),
    );
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [makePaperJsonEntry(234, { questionPaperPath: pdfPath })],
      }),
    );

    for (const status of [403, 500]) {
      r2Status = status;
      putAttempts = 0;
      const res = await runCliCommand(
        'scripts/import-papers.mjs',
        [jsonPath, '--http', api.baseUrl],
        spy.envWithSpyPath(buildR2CliEnv(endpoint)),
      );
      assertCliScriptRan(res);
      assert.notEqual(res.code, 0, `Expected failure on R2 HTTP ${status}`);
      assert.ok(
        putAttempts >= 1,
        `Expected CLI to attempt R2 PUT for status ${status}`,
      );
      assert.match(
        `${res.stderr}\n${res.stdout}`,
        new RegExp(`${status}|error|fail`, 'i'),
      );
    }
    assert.equal(api.posts.length, 0);
  });

  it('T2-35 (F19): Local R2 server HEAD returning 200 with matching x-amz-meta-sha256 avoids duplicate PUT', async (t) => {
    const workDir = createTempWorkDir(t);
    const spy = createPdfToolSpyDir(workDir);
    spy.setMode('larger');
    t.after(() => spy.cleanup());
    const api = await startMockPapersApiServer(t);

    const pdfBytes = createSyntheticPdf({
      pageCount: 2,
      targetMinBytes: 2_150_000,
    });
    const sha = sha256Hex(pdfBytes);
    const etag = `"${sha.slice(0, 32)}"`;

    let headCount = 0;
    let putCount = 0;
    const headHitR2 = createServer((request, response) => {
      const method = (request.method ?? 'GET').toUpperCase();
      if (method === 'HEAD') {
        headCount += 1;
        response.writeHead(200, {
          ETag: etag,
          'Content-Type': 'application/pdf',
          'Content-Length': String(pdfBytes.length),
          'x-amz-meta-sha256': sha,
          'x-amz-checksum-sha256': sha,
        });
        response.end();
        return;
      }
      if (method === 'PUT') {
        putCount += 1;
        request.resume();
        request.once('end', () => {
          response.writeHead(200, { ETag: etag });
          response.end();
        });
        return;
      }
      response.writeHead(404);
      response.end();
    });
    headHitR2.listen(0, '127.0.0.1');
    await once(headHitR2, 'listening');
    const addr = headHitR2.address();
    assert.ok(addr && typeof addr !== 'string');
    t.after(
      () =>
        new Promise<void>((resolve) => {
          headHitR2.close(() => resolve());
        }),
    );

    const pdfPath = path.join(workDir, 'head-hit.pdf');
    writeFileSync(pdfPath, pdfBytes);
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [makePaperJsonEntry(235, { questionPaperPath: pdfPath })],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(`http://127.0.0.1:${addr.port}`)),
    );
    assert.equal(res.code, 0, `CLI failed: ${res.stderr}\n${res.stdout}`);
    assert.ok(headCount >= 1, 'Expected HEAD preflight check against R2');
    assert.equal(
      putCount,
      0,
      'Expected 0 R2 PUTs when HEAD x-amz-meta-sha256 matches',
    );
  });

  it('T2-36 (F20): scripts/import-papers.mjs with no input path or nonexistent JSON path exits non-zero', async (t) => {
    assertImportPapersCliExists();
    const workDir = createTempWorkDir(t);
    const noArgRes = await runCliCommand('scripts/import-papers.mjs', []);
    assertCliScriptRan(noArgRes);
    assert.notEqual(noArgRes.code, 0);
    assert.match(
      `${noArgRes.stderr}\n${noArgRes.stdout}`,
      /usage|input|path|file/i,
    );

    const missingPath = path.join(workDir, 'missing-papers.json');
    const missingRes = await runCliCommand('scripts/import-papers.mjs', [
      missingPath,
    ]);
    assertCliScriptRan(missingRes);
    assert.notEqual(missingRes.code, 0);
    assert.match(
      `${missingRes.stderr}\n${missingRes.stdout}`,
      /ENOENT|no such file|not found|missing/i,
    );
  });

  it('T2-37 (F20): scripts/import-papers.mjs with malformed JSON input exits non-zero cleanly', async (t) => {
    assertImportPapersCliExists();
    const workDir = createTempWorkDir(t);
    const badJsonPath = path.join(workDir, 'malformed.json');
    writeFileSync(badJsonPath, '{ "papers": [ invalid json ');

    const res = await runCliCommand('scripts/import-papers.mjs', [
      badJsonPath,
      '--dry-run',
    ]);
    assertCliScriptRan(res);
    assert.notEqual(res.code, 0);
    assert.match(
      `${res.stderr}\n${res.stdout}`,
      /json|syntax|parse|unexpected/i,
    );
  });

  it('T2-38 (F20): scripts/import-papers.mjs --http without INGEST_TOKEN exits non-zero before making HTTP requests', async (t) => {
    assertImportPapersCliExists();
    const workDir = createTempWorkDir(t);
    const r2 = await startRangeAndR2Server({ bucket: TEST_R2_BUCKET });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(238, {
            questionPaperR2Url: 'https://files.hodivo.app/papers/nda-238.pdf',
            questionPaperHash: sha256Hex(Buffer.from('238')),
            questionPaperSizeBytes: 12_345,
          }),
        ],
      }),
    );

    const envWithoutToken = buildR2CliEnv(r2.r2Endpoint);
    delete envWithoutToken.INGEST_TOKEN;

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      envWithoutToken,
    );
    assert.notEqual(res.code, 0);
    assert.match(`${res.stderr}\n${res.stdout}`, /INGEST_TOKEN/i);
    assert.equal(api.posts.length, 0);
  });

  it('T2-39 (F20): scripts/import-papers.mjs --http --batch-size 0 and --batch-size 501 reject or clamp invalid batch sizes', async (t) => {
    assertImportPapersCliExists();
    const workDir = createTempWorkDir(t);
    const r2 = await startRangeAndR2Server({ bucket: TEST_R2_BUCKET });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const manyPapers = Array.from({ length: 501 }, (_, idx) =>
      makePaperJsonEntry(23900 + idx, {
        questionPaperR2Url: `https://files.hodivo.app/papers/batch-${idx}.pdf`,
        questionPaperHash: sha256Hex(Buffer.from(`batch-${idx}`)),
        questionPaperSizeBytes: 100_000 + idx,
      }),
    );
    const jsonPath = path.join(workDir, 'many.json');
    writeFileSync(jsonPath, JSON.stringify({ papers: manyPapers }));

    const zeroBatchRes = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl, '--batch-size', '0'],
      buildR2CliEnv(r2.r2Endpoint),
    );
    assertCliScriptRan(zeroBatchRes);
    assert.ok(
      zeroBatchRes.code !== 0 ||
        api.posts.every((p) => p.papers.length >= 1 && p.papers.length <= 500),
      '--batch-size 0 must either reject or clamp to 1..500',
    );

    api.posts.length = 0;
    const overBatchRes = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl, '--batch-size', '501'],
      buildR2CliEnv(r2.r2Endpoint),
    );
    assertCliScriptRan(overBatchRes);
    assert.ok(
      overBatchRes.code !== 0 ||
        (api.posts.length >= 2 &&
          api.posts.every(
            (p) => p.papers.length >= 1 && p.papers.length <= 500,
          )),
      '501 items must NEVER be sent in a single HTTP POST request',
    );
  });

  it('T2-40 (F20): scripts/import-papers.mjs --http exits non-zero when server returns 401, 409, or failed > 0', async (t) => {
    assertImportPapersCliExists();
    const workDir = createTempWorkDir(t);
    const r2 = await startRangeAndR2Server({ bucket: TEST_R2_BUCKET });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(240, {
            questionPaperR2Url: 'https://files.hodivo.app/papers/nda-240.pdf',
            questionPaperHash: sha256Hex(Buffer.from('240')),
            questionPaperSizeBytes: 50_000,
          }),
        ],
      }),
    );

    const scenarios: MockApiOptions[] = [
      { forcedStatus: 401, forcedBody: { error: 'Unauthorized' } },
      {
        forcedStatus: 409,
        forcedBody: { error: 'Idempotency-Key payload conflict' },
      },
      {
        forcedStatus: 200,
        forcedBody: {
          batchId: 'b-fail',
          idempotencyKey: 'k-fail',
          replayed: false,
          totalItems: 1,
          succeeded: 0,
          failed: 1,
          items: [
            {
              itemIndex: 0,
              status: 'FAILED',
              errorCode: 'INVALID_YEAR',
              error: 'Simulated validation failure',
            },
          ],
        },
      },
    ];

    for (const scenario of scenarios) {
      api.posts.length = 0;
      api.setOverride(scenario);
      const res = await runCliCommand(
        'scripts/import-papers.mjs',
        [jsonPath, '--http', api.baseUrl],
        buildR2CliEnv(r2.r2Endpoint),
      );
      assertCliScriptRan(res);
      assert.equal(api.posts.length, 1, 'Expected CLI to POST to mock API');
      assert.notEqual(
        res.code,
        0,
        `CLI must exit non-zero for response ${JSON.stringify(scenario)}`,
      );
    }
  });

  it('T2-41 (F20): scripts/import-papers.mjs --dry-run with mixed valid and aggregator-URL items reports validation failure with 0 R2/HTTP writes', async (t) => {
    assertImportPapersCliExists();
    const workDir = createTempWorkDir(t);
    const r2 = await startRangeAndR2Server({ bucket: TEST_R2_BUCKET });
    t.after(() => r2.close());
    const api = await startMockPapersApiServer(t);

    const jsonPath = path.join(workDir, 'mixed-dry-run.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(2411),
          makePaperJsonEntry(2412, {
            questionPaperOfficialUrl: 'https://www.sarkariresult.com/nda.pdf',
          }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--dry-run', '--http', api.baseUrl],
      buildR2CliEnv(r2.r2Endpoint),
    );
    assertCliScriptRan(res);
    assert.notEqual(res.code, 0);
    assert.match(
      `${res.stderr}\n${res.stdout}`,
      /aggregator|sarkariresult|blocked|invalid|official/i,
    );
    assert.equal(r2.getPutCalls().length, 0);
    assert.equal(api.posts.length, 0);
  });

  it('T2-42 (F17): R2 CORS deployment/r2-cors.json rejects disallowed origin (https://evil.example) on preflight', async (t) => {
    const corsPath = path.join(REPO_ROOT, 'deployment', 'r2-cors.json');
    const raw = await readFile(corsPath, 'utf8');
    const rules = JSON.parse(raw) as R2CorsRule[];
    assert.ok(Array.isArray(rules) && rules.length >= 1);

    const allowedOrigins = rules[0].AllowedOrigins;
    assert.ok(!allowedOrigins.includes('https://evil.example'));
    assert.ok(!allowedOrigins.includes('*'));

    const r2: RangeR2ServerHandle = await startRangeAndR2Server({
      bucket: TEST_R2_BUCKET,
      allowedOrigins,
      allowLoopbackOrigins: false,
    });
    t.after(() => r2.close());

    const preflight = await fetch(`${r2.baseUrl}/papers/upsc-nda/test.pdf`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil.example',
        'Access-Control-Request-Method': 'GET',
      },
    });
    assert.equal(preflight.status, 403);
    assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  });

  it('T2-43 (F17): R2 Range request with out-of-bounds or invalid Range returns 416 Range Not Satisfiable', async (t) => {
    const r2 = await startRangeAndR2Server({ bucket: TEST_R2_BUCKET });
    t.after(() => r2.close());

    const pdf = createSyntheticPdf({ pageCount: 1, targetMinBytes: 4096 });
    const key = 'papers/upsc-nda/range-oob.pdf';
    r2.registerPdf(key, pdf, 'application/pdf');

    const oobRes = await fetch(`${r2.baseUrl}/${key}`, {
      method: 'GET',
      headers: { Range: 'bytes=999999999-' },
    });
    assert.equal(oobRes.status, 416);
    assert.equal(oobRes.headers.get('content-range'), `bytes */${pdf.length}`);

    const syntaxRes = await fetch(`${r2.baseUrl}/${key}`, {
      method: 'GET',
      headers: { Range: 'items=0-10' },
    });
    assert.equal(syntaxRes.status, 416);
    assert.equal(
      syntaxRes.headers.get('content-range'),
      `bytes */${pdf.length}`,
    );
  });

  it('T2-44 (F18): Missing PDF binary fails loudly with actionable diagnostic (zero silent skips)', async (t) => {
    const compressionModulePath = path.join(
      REPO_ROOT,
      'src',
      'lib',
      'pdf-compression.ts',
    );
    assert.ok(
      existsSync(compressionModulePath),
      `Expected ${compressionModulePath} to exist`,
    );

    const workDir = createTempWorkDir(t);
    const emptyBinDir = path.join(workDir, 'empty-bin');
    mkdirSync(emptyBinDir, { recursive: true });
    const pdfPath = path.join(workDir, 'needs-qpdf.pdf');
    writeFileSync(
      pdfPath,
      createSyntheticPdf({ pageCount: 1, targetMinBytes: 8192 }),
    );

    const mod = (await import(pathToFileURL(compressionModulePath).href)) as {
      compressPdfFile: (
        inputPath: string,
        opts?: { binaries?: { qpdf?: string } },
      ) => Promise<unknown>;
    };

    const missingQpdf = path.join(emptyBinDir, 'nonexistent-qpdf');
    await assert.rejects(
      () => mod.compressPdfFile(pdfPath, { binaries: { qpdf: missingQpdf } }),
      /qpdf|missing|not executable|ENOENT/i,
    );
  });

  it('T2-45 (F19): Missing PDF file referenced by paper JSON entry fails cleanly with diagnostic and exits non-zero', async (t) => {
    assertImportPapersCliExists();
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

    const nonexistentPdf = path.join(workDir, 'does-not-exist.pdf');
    const jsonPath = path.join(workDir, 'papers.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        papers: [
          makePaperJsonEntry(245, { questionPaperPath: nonexistentPdf }),
        ],
      }),
    );

    const res = await runCliCommand(
      'scripts/import-papers.mjs',
      [jsonPath, '--http', api.baseUrl],
      spy.envWithSpyPath(buildR2CliEnv(r2.r2Endpoint)),
    );
    assertCliScriptRan(res);
    assert.notEqual(res.code, 0);
    assert.match(
      `${res.stderr}\n${res.stdout}`,
      /ENOENT|no such file|not found|missing/i,
    );
    assert.equal(r2.getPutCalls().length, 0);
  });
});

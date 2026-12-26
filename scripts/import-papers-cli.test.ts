import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createPdfToolSpyDir,
  createSyntheticPdf,
} from '../tests/e2e/helpers/pdf-fixtures.js';
import { startRangeAndR2Server } from '../tests/e2e/helpers/range-r2-server.js';

interface RecordedImportPost {
  authorization: string | null;
  idempotencyKey: string | null;
  body: Record<string, unknown>;
}

async function runImportPapersCli(
  args: string[],
  options: {
    env?: NodeJS.ProcessEnv;
    stdinText?: string;
    cwd?: string;
  } = {},
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        '--no-network-family-autoselection',
        'scripts/import-papers.mjs',
        ...args,
      ],
      {
        cwd: options.cwd ?? process.cwd(),
        env: {
          ...process.env,
          DOTENV_CONFIG_PATH: '/dev/null',
          ...options.env,
        },
        stdio: [
          options.stdinText !== undefined ? 'pipe' : 'ignore',
          'pipe',
          'pipe',
        ],
      },
    );

    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));

    if (options.stdinText !== undefined && child.stdin) {
      child.stdin.write(options.stdinText, 'utf8');
      child.stdin.end();
    }
  });
}

async function startMockAdminAndOfficialServer(
  fixtures: Record<string, Buffer>,
) {
  const posts: RecordedImportPost[] = [];
  let nextPostStatus = 200;
  let nextPostResponseFactory:
    | ((body: Record<string, unknown>, idx: number) => Record<string, unknown>)
    | null = null;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname.startsWith('/official/')) {
      const buf = fixtures[url.pathname];
      if (!buf) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Length': String(buf.length),
      });
      res.end(buf);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/admin/import-papers') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(
          typeof chunk === 'string'
            ? Buffer.from(chunk, 'utf8')
            : Buffer.from(chunk),
        );
      }
      const parsed = JSON.parse(
        Buffer.concat(chunks).toString('utf8'),
      ) as Record<string, unknown>;
      const idx = posts.length;
      posts.push({
        authorization:
          typeof req.headers.authorization === 'string'
            ? req.headers.authorization
            : null,
        idempotencyKey:
          typeof req.headers['idempotency-key'] === 'string'
            ? req.headers['idempotency-key']
            : null,
        body: parsed,
      });

      const papers = Array.isArray(parsed.papers) ? parsed.papers : [];
      const payload = nextPostResponseFactory
        ? nextPostResponseFactory(parsed, idx)
        : {
            succeeded: papers.length,
            failed: 0,
            replayed: false,
            items: papers.map((_, itemIndex) => ({
              itemIndex,
              status: 'CREATED',
            })),
          };
      res.writeHead(nextPostStatus, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    posts,
    setPostStatus(status: number) {
      nextPostStatus = status;
    },
    setPostResponseFactory(
      factory:
        | ((
            body: Record<string, unknown>,
            idx: number,
          ) => Record<string, unknown>)
        | null,
    ) {
      nextPostResponseFactory = factory;
    },
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test('CLI rejects missing input path and invalid --batch-size flags', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'aptus-papers-cli-bad-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const inputFile = path.join(dir, 'papers.json');
  await writeFile(inputFile, '[]');

  const noArg = await runImportPapersCli([]);
  assert.equal(noArg.code, 1);
  assert.match(noArg.stderr, /Usage:/i);

  for (const badBatch of ['0', '501', 'abc']) {
    const res = await runImportPapersCli([
      inputFile,
      '--dry-run',
      '--batch-size',
      badBatch,
    ]);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /batch-size/i);
  }
});

test('--dry-run validates official URLs, computes local SHA-256, and performs zero R2 PUTs or HTTP POSTs', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'aptus-papers-dry-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const r2 = await startRangeAndR2Server({
    bucket: 'hodivo-papers',
    accessKeyId: 'k',
    secretAccessKey: 's',
  });
  t.after(() => r2.close());

  const api = await startMockAdminAndOfficialServer({});
  t.after(() => api.close());

  const localAk = path.join(dir, 'ak.pdf');
  await writeFile(localAk, createSyntheticPdf(1));

  const validJson = path.join(dir, 'valid.json');
  await writeFile(
    validJson,
    JSON.stringify({
      papers: [
        {
          examKey: 'UPSC NDA & NA',
          examName: 'UPSC NDA & NA',
          title: 'NDA (I) 2026 Mathematics',
          year: 2026,
          questionPaperOfficialUrl:
            'https://www.upsc.gov.in/uploads/nda-2026.pdf',
          answerKeyPath: localAk,
          answerKeyStatus: 'FINAL',
        },
      ],
    }),
  );

  const dryRes = await runImportPapersCli(
    [validJson, '--dry-run', '--http', api.baseUrl],
    {
      env: {
        R2_ENDPOINT: r2.r2Endpoint,
        R2_BUCKET: 'hodivo-papers',
      },
    },
  );
  assert.equal(dryRes.code, 0, dryRes.stderr);
  assert.match(dryRes.stdout, /\[DRY-RUN\]/);
  assert.equal(r2.putCalls.length, 0);
  assert.equal(api.posts.length, 0);

  const blockedJson = path.join(dir, 'blocked.json');
  await writeFile(
    blockedJson,
    JSON.stringify([
      {
        examKey: 'upsc-nda',
        examName: 'UPSC NDA',
        title: 'NDA Maths',
        year: 2026,
        questionPaperOfficialUrl: 'https://www.sarkariresult.com/nda.pdf',
      },
    ]),
  );
  const blockedRes = await runImportPapersCli([blockedJson, '--dry-run']);
  assert.equal(blockedRes.code, 1);
  assert.match(blockedRes.stderr, /blocked|aggregator/i);
});

test('CLI compresses (< 2 MB qpdf-only, >= 2 MB ocrmypdf/gs + qpdf), uploads to R2, skips on re-run, and sends deterministic Idempotency-Key', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'aptus-papers-e2e-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());

  const r2 = await startRangeAndR2Server({
    bucket: 'hodivo-papers',
    accessKeyId: 'test-key-id',
    secretAccessKey: 'test-secret-key',
    region: 'auto',
    service: 's3',
  });
  t.after(() => r2.close());

  const largeQp = createSyntheticPdf({
    pageCount: 2,
    targetMinBytes: 2_200_000,
  });
  const smallAk = createSyntheticPdf(1);
  const api = await startMockAdminAndOfficialServer({
    '/official/qp-large.pdf': largeQp,
  });
  t.after(() => api.close());

  const akFile = path.join(dir, 'answer-key.pdf');
  await writeFile(akFile, smallAk);

  const papersFile = path.join(dir, 'papers.json');
  await writeFile(
    papersFile,
    JSON.stringify({
      papers: [
        {
          examKey: 'UPSC NDA & NA',
          examName: 'UPSC NDA & NA',
          title: 'NDA (I) 2026 Mathematics',
          year: 2026,
          questionPaperOfficialUrl: `${api.baseUrl}/official/qp-large.pdf`,
          answerKeyPath: './answer-key.pdf',
          answerKeyStatus: 'FINAL',
          previewQuestions: [{ q: 'Sample trigonometry question' }],
        },
      ],
    }),
  );

  const env = {
    ...spy.envWithSpyPath(),
    APTUS_API_URL: api.baseUrl,
    INGEST_TOKEN: 'test-ingest-token-12345678901234567890',
    R2_ENDPOINT: r2.r2Endpoint,
    R2_BUCKET: 'hodivo-papers',
    R2_ACCESS_KEY_ID: 'test-key-id',
    R2_SECRET_ACCESS_KEY: 'test-secret-key',
    R2_PUBLIC_BASE_URL: 'https://files.hodivo.app',
  };

  const run1 = await runImportPapersCli(
    [papersFile, '--http', api.baseUrl, '--batch-size', '2'],
    { env },
  );
  assert.equal(run1.code, 0, run1.stderr);

  const invocations1 = spy.getInvocations();
  const ocrCalls = invocations1.filter(
    (c) => c.tool === 'ocrmypdf' && !c.args.includes('--help'),
  );
  assert.equal(ocrCalls.length, 1);
  assert.ok(ocrCalls[0].args.includes('--optimize'));
  assert.ok(ocrCalls[0].args.includes('--skip-text'));
  assert.ok(ocrCalls[0].args.includes('--jbig2-lossless'));
  assert.equal(ocrCalls[0].args.includes('--jbig2-lossy'), false);
  assert.equal(
    invocations1.some((c) => c.tool === 'gs'),
    false,
  );

  assert.equal(r2.putCalls.length, 2);
  assert.equal(api.posts.length, 1);
  const post1 = api.posts[0];
  assert.equal(
    post1.authorization,
    'Bearer test-ingest-token-12345678901234567890',
  );
  assert.match(post1.idempotencyKey ?? '', /^[A-Za-z0-9._:-]{1,128}$/);

  const postedPapers = post1.body.papers as Array<Record<string, unknown>>;
  assert.equal(postedPapers.length, 1);
  const paper = postedPapers[0];
  assert.equal(paper.examKey, 'upsc-nda-na');
  assert.equal(paper.slug, '2026-nda-i-2026-mathematics');
  assert.equal(
    paper.questionPaperR2Url,
    'https://files.hodivo.app/papers/upsc-nda-na/2026-nda-i-2026-mathematics-question-paper.pdf',
  );
  assert.equal(
    paper.answerKeyR2Url,
    'https://files.hodivo.app/papers/upsc-nda-na/2026-nda-i-2026-mathematics-answer-key.pdf',
  );
  assert.match(String(paper.questionPaperHash), /^[a-f0-9]{64}$/);
  assert.match(String(paper.answerKeyHash), /^[a-f0-9]{64}$/);
  assert.equal(typeof paper.questionPaperSizeBytes, 'number');
  assert.equal(typeof paper.answerKeySizeBytes, 'number');
  assert.equal(paper.answerKeyStatus, 'FINAL');

  // Re-run with identical inputs -> HEAD hits skip both R2 PUTs and reuse exact Idempotency-Key
  spy.resetInvocations();
  r2.resetCalls();
  const run2 = await runImportPapersCli([papersFile, '--http'], { env });
  assert.equal(run2.code, 0, run2.stderr);
  assert.equal(r2.putCalls.length, 0);
  assert.equal(r2.headCalls.length, 2);
  assert.deepEqual(spy.getInvocations(), []);
  assert.equal(api.posts.length, 2);
  assert.equal(api.posts[1].idempotencyKey, post1.idempotencyKey);

  // --color routes a fresh >= 2 MB file through gs instead of ocrmypdf
  spy.resetInvocations();
  r2.clearObjects();
  const colorRun = await runImportPapersCli([papersFile, '--http', '--color'], {
    env,
  });
  assert.equal(colorRun.code, 0, colorRun.stderr);
  const colorInvocations = spy.getInvocations();
  assert.equal(
    colorInvocations.some((c) => c.tool === 'gs'),
    true,
  );
  assert.equal(
    colorInvocations.some((c) => c.tool === 'ocrmypdf'),
    false,
  );
});

test('stdin (-) partial update omits absent optional fields and batches with distinct Idempotency-Keys', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'aptus-papers-stdin-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());

  const r2 = await startRangeAndR2Server({
    bucket: 'hodivo-papers',
    accessKeyId: 'k1',
    secretAccessKey: 's1',
  });
  t.after(() => r2.close());

  const api = await startMockAdminAndOfficialServer({});
  t.after(() => api.close());

  const akPath = path.join(dir, 'final-key.pdf');
  await writeFile(akPath, createSyntheticPdf(1));

  const env = {
    ...spy.envWithSpyPath(),
    INGEST_TOKEN: 'test-ingest-token-12345678901234567890',
    R2_ENDPOINT: r2.r2Endpoint,
    R2_BUCKET: 'hodivo-papers',
    R2_ACCESS_KEY_ID: 'k1',
    R2_SECRET_ACCESS_KEY: 's1',
  };

  const partialPayload = JSON.stringify({
    papers: [
      {
        examKey: 'UPSC NDA',
        slug: '2026-nda-1-maths',
        examName: 'UPSC NDA',
        title: 'Maths',
        year: 2026,
        answerKeyPath: akPath,
        answerKeyStatus: 'FINAL',
      },
      {
        examKey: 'SSC CGL',
        slug: '2026-ssc-cgl-t1',
        examName: 'SSC CGL',
        title: 'Tier 1',
        year: 2026,
      },
      {
        examKey: 'JKSSB Driver',
        slug: '2025-set-a',
        examName: 'JKSSB Driver',
        title: 'Set A',
        year: 2025,
      },
    ],
  });

  const res = await runImportPapersCli(
    ['-', '--http', api.baseUrl, '--batch-size', '2'],
    { env, stdinText: partialPayload },
  );
  assert.equal(res.code, 0, res.stderr);
  assert.equal(api.posts.length, 2);

  const batch1Papers = api.posts[0].body.papers as Array<
    Record<string, unknown>
  >;
  const batch2Papers = api.posts[1].body.papers as Array<
    Record<string, unknown>
  >;
  assert.equal(batch1Papers.length, 2);
  assert.equal(batch2Papers.length, 1);
  assert.notEqual(api.posts[0].idempotencyKey, api.posts[1].idempotencyKey);

  // Merge-safe partial update: absent QP fields must remain omitted (not null)
  const partialPaper = batch1Papers[0];
  assert.equal('questionPaperR2Url' in partialPaper, false);
  assert.equal('questionPaperOfficialUrl' in partialPaper, false);
  assert.equal('questionPaperHash' in partialPaper, false);
  assert.equal('questionPaperSizeBytes' in partialPaper, false);
  assert.ok(typeof partialPaper.answerKeyR2Url === 'string');

  // HTTP 500 or partial item failure exits 1
  api.setPostStatus(500);
  const errRes = await runImportPapersCli(['-', '--http', api.baseUrl], {
    env,
    stdinText: JSON.stringify([
      { examKey: 'upsc-nda', examName: 'UPSC NDA', title: 'Test', year: 2026 },
    ]),
  });
  assert.equal(errRes.code, 1);

  api.setPostStatus(200);
  api.setPostResponseFactory(() => ({
    succeeded: 0,
    failed: 1,
    replayed: false,
    items: [
      { itemIndex: 0, status: 'FAILED', errorCode: 'bad_item', error: 'fail' },
    ],
  }));
  const failedItemRes = await runImportPapersCli(['-', '--http', api.baseUrl], {
    env,
    stdinText: JSON.stringify([
      { examKey: 'upsc-nda', examName: 'UPSC NDA', title: 'Test', year: 2026 },
    ]),
  });
  assert.equal(failedItemRes.code, 1);
});

test('import-papers CLI: --precompressed uploads local PDF directly without re-running compression', async (t) => {
  const workDir = await mkdtemp(path.join(tmpdir(), 'aptus-precompressed-'));
  t.after(() => rm(workDir, { recursive: true, force: true }));

  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());

  const r2 = await startRangeAndR2Server({
    bucket: 'hodivo-papers',
    accessKeyId: 'k1',
    secretAccessKey: 's1',
  });
  t.after(() => r2.close());

  const api = await startMockAdminAndOfficialServer({});
  t.after(() => api.close());

  const localPdfPath = path.join(workDir, 'reviewed-scan.pdf');
  const pdfBuf = createSyntheticPdf(64);
  await writeFile(localPdfPath, pdfBuf);

  const env: NodeJS.ProcessEnv = {
    ...spy.envWithSpyPath(),
    INGEST_TOKEN: 'test-ingest-token-12345678901234567890',
    R2_ENDPOINT: r2.r2Endpoint,
    R2_BUCKET: 'hodivo-papers',
    R2_ACCESS_KEY_ID: 'k1',
    R2_SECRET_ACCESS_KEY: 's1',
  };

  const res = await runImportPapersCli(
    ['-', '--http', api.baseUrl, '--precompressed'],
    {
      env,
      stdinText: JSON.stringify([
        {
          examKey: 'bpsc-aedo',
          examName: 'BPSC AEDO',
          slug: '2022-precompressed-test',
          title: 'BPSC AEDO 2022 Precompressed',
          year: 2022,
          questionPaperLocalPath: localPdfPath,
          questionPaperOfficialUrl: 'https://bpsc.bihar.gov.in/test.pdf',
          answerKeyStatus: 'NONE',
        },
      ]),
    },
  );
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /\(precompressed, \d+ bytes\)/);
  assert.equal(api.posts.length, 1);
  const posted = (
    api.posts[0].body.papers as Array<Record<string, unknown>>
  )[0];
  assert.equal(posted.questionPaperSizeBytes, pdfBuf.length);
});

test('CLI passes reader URLs, official URLs, and exact job IDs through without fetching or uploading', async (t) => {
  const api = await startMockAdminAndOfficialServer({});
  t.after(() => api.close());

  const paper = {
    examKey: 'test-exam',
    slug: 'test-paper',
    examName: 'Test Exam',
    title: 'Test paper',
    year: 2026,
    questionPaperOfficialUrl: `${api.baseUrl}/official/questions`,
    answerKeyOfficialUrl: `${api.baseUrl}/official/answers`,
    questionPaperReaderUrl: 'https://cdn.example.org/document/q',
    answerKeyReaderUrl: 'https://cdn.example.org/document/a',
  };
  const papers = [
    paper,
    {
      ...paper,
      slug: 'linked-paper',
      jobId: 'exact-post',
      seoTitle: 'Official test paper',
    },
    { ...paper, slug: 'cleared-paper', jobId: null, seoTitle: null },
  ];
  const result = await runImportPapersCli(['-', '--http', api.baseUrl], {
    env: { INGEST_TOKEN: 'fictional-cli-credential' },
    stdinText: JSON.stringify(papers),
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(api.posts[0]?.body.papers, papers);
});

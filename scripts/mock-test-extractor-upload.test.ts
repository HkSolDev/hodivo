import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validateCuratedPaperImportPayload } from '../src/lib/mock-test-importer.js';
import { sha256Hex } from '../src/lib/r2-client.js';
import { startRangeAndR2Server } from '../tests/e2e/helpers/range-r2-server.js';
import {
  isLoopbackImportUrl,
  parseCliArgs,
  processCroppedPaper,
  resolveSafeCropPath,
} from '../tools/mock-test-extractor/upload.js';

const PNG_1X1_A = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const PNG_1X1_B = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const TEST_EXAM_KEY = 'sample-exam';
const TEST_PAPER_ID = 'sample-exam-2026-p1';
const TEST_TOKEN = 'test-ingest-token-abcdef123456';

function createTempFixtureDir(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-extractor-upload-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function withNodeEnv<T>(value: string, fn: () => Promise<T>): Promise<T> {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = value;
  return fn().finally(() => {
    if (prev === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = prev;
    }
  });
}

function buildCroppedJson(options?: {
  questionCropPath?: string;
  optionACropPath?: string;
  optionBCropPath?: string;
  questionNeedsReview?: unknown;
  questionDiagramAlt?: string;
  optionBDiagramAlt?: string;
}): Record<string, unknown> {
  return {
    exam: {
      groupId: 'engineering',
      groupLabel: 'Engineering',
      examKey: TEST_EXAM_KEY,
      examName: 'Sample Exam',
    },
    sourcePaper: {
      sourcePaperId: TEST_PAPER_ID,
      setSlug: '2026-paper-1',
      title: 'Sample Exam 2026 Paper 1',
      examCycleYear: 2026,
      stageId: 'paper-1',
      stageLabel: 'Paper 1',
      paperTypeId: 'main',
      paperTypeLabel: 'Main',
      sittingDate: '2026-02-01',
      shift: 'Morning',
      verificationStatus: 'pending',
    },
    questions: [
      {
        id: `${TEST_PAPER_ID}-q1`,
        sourcePaperId: TEST_PAPER_ID,
        sourceQuestionNumber: 1,
        sectionId: 'core',
        topicId: 'circuits',
        language: 'en',
        prompt: 'Identify the correct waveform for the circuit shown.',
        questionType: 'single-choice',
        needsReview: options?.questionNeedsReview ?? [],
        diagrams: [{ page: 1, box: [0, 0, 100, 100] }],
        ...(options?.questionCropPath
          ? { diagramCropPath: options.questionCropPath }
          : {}),
        diagramAlt:
          options?.questionDiagramAlt ?? 'Circuit diagram for question 1',
        options: [
          {
            id: 'a',
            text: '',
            questionType: 'single-choice',
            needsReview: [],
            diagrams: [{ page: 1, box: [0, 100, 50, 150] }],
            ...(options?.optionACropPath
              ? { diagramCropPath: options.optionACropPath }
              : {}),
            diagramAlt: 'Waveform A',
          },
          {
            id: 'b',
            text: 'Zero output',
            needsReview: [],
            diagrams: [],
            ...(options?.optionBCropPath
              ? { diagramCropPath: options.optionBCropPath }
              : {}),
            ...(options?.optionBDiagramAlt
              ? { diagramAlt: options.optionBDiagramAlt }
              : {}),
          },
        ],
        correctOptionId: 'a',
        answerSource: 'official_final',
        explanation: 'Option A matches the transient response.',
      },
    ],
    excludedQuestions: [
      {
        id: `${TEST_PAPER_ID}-q2`,
        sourceQuestionNumber: 2,
        questionType: 'NAT',
        reason: 'Numerical answer type excluded from MCQ mock.',
      },
    ],
  };
}

test('parseCliArgs defaults dryRun to true unless --upload-r2 or --post is set', () => {
  const dry = parseCliArgs(['--input', 'cropped.json']);
  assert.equal(dry.dryRun, true);
  assert.equal(dry.uploadR2, false);
  assert.equal(dry.post, false);
  assert.equal(dry.mode, 'count-only');

  const upload = parseCliArgs(['--input', 'cropped.json', '--upload-r2']);
  assert.equal(upload.dryRun, false);
  assert.equal(upload.uploadR2, true);

  const post = parseCliArgs([
    '--input=cropped.json',
    '--post',
    '--mode=rule-bound',
    '--rule-version-id',
    'sample-rule-v1',
    '--confirm-production',
    '--force-upload',
    '--allow-flagged',
  ]);
  assert.equal(post.dryRun, false);
  assert.equal(post.post, true);
  assert.equal(post.mode, 'rule-bound');
  assert.equal(post.ruleVersionId, 'sample-rule-v1');
  assert.equal(post.confirmProduction, true);
  assert.equal(post.forceUpload, true);
  assert.equal(post.allowFlagged, true);

  const explicitDry = parseCliArgs([
    '--input',
    'cropped.json',
    '--upload-r2',
    '--dry-run',
  ]);
  assert.equal(explicitDry.dryRun, true);
});

test('dry-run validates payload, strips extractor keys, excludes NAT questions, and makes zero R2 calls', async (t) => {
  const dir = createTempFixtureDir(t);
  const cropsDir = path.join(dir, 'crops');
  fs.mkdirSync(cropsDir, { recursive: true });
  fs.writeFileSync(path.join(cropsDir, 'q1.png'), PNG_1X1_A);
  fs.writeFileSync(path.join(cropsDir, 'q1-opt-a.png'), PNG_1X1_B);

  const inputPath = path.join(dir, 'cropped.json');
  const outPath = path.join(dir, 'output', 'payload.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'crops/q1.png',
        optionACropPath: 'crops/q1-opt-a.png',
      }),
    ),
  );

  let fetchCalled = false;
  const failFetch: typeof fetch = async () => {
    fetchCalled = true;
    throw new Error('fetch must not be called during dry-run');
  };

  const { payload, summary } = await processCroppedPaper({
    inputPath,
    outPath,
    dryRun: true,
    env: {},
    fetchImpl: failFetch,
    importFetchImpl: failFetch,
  });

  assert.equal(fetchCalled, false);
  assert.equal(summary.dryRun, true);
  assert.equal(summary.uploadR2, false);
  assert.equal(summary.posted, false);
  assert.equal(summary.questionCount, 1);
  assert.equal(summary.excludedCount, 1);
  assert.equal(summary.uploads.length, 2);
  assert.ok(summary.uploads.every((u) => u.dryRun && !u.skipped));

  // Re-validate through the canonical importer validator
  const revalidated = validateCuratedPaperImportPayload(payload);
  assert.equal(revalidated.paper.questions.length, 1);
  assert.deepEqual(revalidated.paper.questionIds, [`${TEST_PAPER_ID}-q1`]);

  const shaA = sha256Hex(PNG_1X1_A);
  const shaB = sha256Hex(PNG_1X1_B);
  const q = revalidated.paper.questions[0]!;
  assert.equal(
    q.diagramUrl,
    `https://files.hodivo.app/mock-diagrams/${TEST_EXAM_KEY}/${TEST_PAPER_ID}/${shaA}.png`,
  );
  assert.equal(q.diagramAlt, 'Circuit diagram for question 1');

  // Ensure extractor-only fields were stripped from question and options
  const rawQuestion = q as unknown as Record<string, unknown>;
  for (const forbidden of [
    'diagrams',
    'diagramCropPath',
    'needsReview',
    'questionType',
  ]) {
    assert.equal(Object.hasOwn(rawQuestion, forbidden), false);
  }

  const optA = q.options[0]!;
  assert.equal(
    optA.diagramUrl,
    `https://files.hodivo.app/mock-diagrams/${TEST_EXAM_KEY}/${TEST_PAPER_ID}/${shaB}.png`,
  );
  const rawOptA = optA as unknown as Record<string, unknown>;
  for (const forbidden of [
    'diagrams',
    'diagramCropPath',
    'needsReview',
    'questionType',
  ]) {
    assert.equal(Object.hasOwn(rawOptA, forbidden), false);
  }

  // Plain option must contain only { id, text }
  const optB = q.options[1]!;
  assert.deepEqual(Object.keys(optB).sort(), ['id', 'text']);
  assert.deepEqual(optB, { id: 'b', text: 'Zero output' });

  // Verify --out file matches
  const written = JSON.parse(fs.readFileSync(outPath, 'utf8')) as unknown;
  assert.deepEqual(validateCuratedPaperImportPayload(written), revalidated);
});

test('upload-r2 deduplicates identical SHA-256 crops and skips PUT on second run', async (t) => {
  const dir = createTempFixtureDir(t);
  const cropsDir = path.join(dir, 'crops');
  fs.mkdirSync(cropsDir, { recursive: true });
  // Two different files containing identical PNG bytes
  fs.writeFileSync(path.join(cropsDir, 'q1.png'), PNG_1X1_A);
  fs.writeFileSync(path.join(cropsDir, 'q1-dup.png'), PNG_1X1_A);

  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'crops/q1.png',
        optionACropPath: 'crops/q1-dup.png',
      }),
    ),
  );

  const r2 = await startRangeAndR2Server({
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
    region: 'auto',
    service: 's3',
  });
  t.after(() => r2.close());

  const r2Config = {
    endpoint: r2.r2Endpoint,
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
    region: 'auto',
    service: 's3',
    publicBaseUrl: r2.baseUrl,
  };

  await withNodeEnv('test', async () => {
    const first = await processCroppedPaper({
      inputPath,
      uploadR2: true,
      dryRun: false,
      r2Config,
      publicBaseUrl: r2.baseUrl,
      env: {},
    });

    assert.equal(first.summary.uploadR2, true);
    assert.equal(first.summary.uploads.length, 1);
    assert.equal(first.summary.uploads[0]?.skipped, false);
    assert.equal(r2.putCalls.length, 1);

    const expectedSha = sha256Hex(PNG_1X1_A);
    const expectedKey = `mock-diagrams/${TEST_EXAM_KEY}/${TEST_PAPER_ID}/${expectedSha}.png`;
    assert.equal(r2.hasObject(expectedKey), true);
    assert.equal(r2.getObject(expectedKey)?.contentType, 'image/png');
    assert.equal(
      first.payload.paper.questions[0]?.diagramUrl,
      `${r2.baseUrl}/${expectedKey}`,
    );
    assert.equal(
      first.payload.paper.questions[0]?.options[0]?.diagramUrl,
      `${r2.baseUrl}/${expectedKey}`,
    );

    const second = await processCroppedPaper({
      inputPath,
      uploadR2: true,
      dryRun: false,
      r2Config,
      publicBaseUrl: r2.baseUrl,
      env: {},
    });

    assert.equal(second.summary.uploads.length, 1);
    assert.equal(second.summary.uploads[0]?.skipped, true);
    assert.equal(r2.putCalls.length, 1);
  });
});

test('rejects path traversal, absolute paths, and escaping symlinks', async (t) => {
  const dir = createTempFixtureDir(t);
  const outsideDir = createTempFixtureDir(t);
  const secretPath = path.join(outsideDir, 'secret.png');
  fs.writeFileSync(secretPath, PNG_1X1_A);

  const linkPath = path.join(dir, 'escape.png');
  fs.symlinkSync(secretPath, linkPath);

  assert.throws(
    () => resolveSafeCropPath(dir, '../secret.png'),
    /escapes the input directory/,
  );
  assert.throws(() => resolveSafeCropPath(dir, secretPath), /must be relative/);
  assert.throws(
    () => resolveSafeCropPath(dir, 'escape.png'),
    /symlink escapes the input directory/,
  );

  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(buildCroppedJson({ questionCropPath: '../secret.png' })),
  );
  await assert.rejects(
    () => processCroppedPaper({ inputPath, dryRun: true, env: {} }),
    /escapes the input directory/,
  );
});

test('rejects invalid non-image crop bytes disguised as png', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(
    path.join(dir, 'fake.png'),
    Buffer.from('<html><body>not an image</body></html>', 'utf8'),
  );
  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(buildCroppedJson({ questionCropPath: 'fake.png' })),
  );

  await assert.rejects(
    () => processCroppedPaper({ inputPath, dryRun: true, env: {} }),
    /image|format|png|webp|jpeg|unsupported/i,
  );
});

test('enforces --post guardrails for preview URLs and non-loopback targets', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);
  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'q1.png',
        optionACropPath: 'q1.png',
      }),
    ),
  );

  assert.equal(isLoopbackImportUrl('http://127.0.0.1:8081'), true);
  assert.equal(isLoopbackImportUrl('http://localhost:8081'), true);
  assert.equal(isLoopbackImportUrl('http://[::1]:8081'), true);
  assert.equal(isLoopbackImportUrl('https://api.hodivo.app'), false);

  await assert.rejects(
    () =>
      processCroppedPaper({
        inputPath,
        post: true,
        uploadR2: false,
        dryRun: false,
        importUrl: 'http://127.0.0.1:8081',
        env: { INGEST_TOKEN: TEST_TOKEN },
      }),
    /without --upload-r2/,
  );

  await assert.rejects(
    () =>
      processCroppedPaper({
        inputPath,
        post: true,
        uploadR2: true,
        dryRun: false,
        importUrl: 'https://api.hodivo.app',
        confirmProduction: false,
        env: { INGEST_TOKEN: TEST_TOKEN },
      }),
    /--confirm-production/,
  );

  await assert.rejects(
    () =>
      processCroppedPaper({
        inputPath,
        post: true,
        uploadR2: false,
        dryRun: false,
        importUrl: 'http://127.0.0.1:8081',
        env: {},
      }),
    /INGEST_TOKEN/,
  );
});

test('--post sends Bearer authorization and valid JSON body to /api/admin/import-mock-tests', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);
  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'q1.png',
        optionACropPath: 'q1.png',
      }),
    ),
  );

  const r2 = await startRangeAndR2Server({
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
  });
  t.after(() => r2.close());

  let receivedPath = '';
  let receivedAuth = '';
  let receivedBody: unknown = null;

  const importServer = createServer(async (req, res) => {
    receivedPath = req.url ?? '';
    receivedAuth = req.headers.authorization ?? '';
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.from(chunk));
    }
    receivedBody = JSON.parse(
      Buffer.concat(chunks).toString('utf8'),
    ) as unknown;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({ status: 'ok', setId: `${TEST_EXAM_KEY}:2026-paper-1` }),
    );
  });
  importServer.listen(0, '127.0.0.1');
  await once(importServer, 'listening');
  t.after(
    () => new Promise<void>((resolve) => importServer.close(() => resolve())),
  );
  const addr = importServer.address();
  assert.ok(addr && typeof addr !== 'string');
  const importUrl = `http://127.0.0.1:${addr.port}`;

  await withNodeEnv('test', async () => {
    const { summary } = await processCroppedPaper({
      inputPath,
      uploadR2: true,
      post: true,
      dryRun: false,
      importUrl,
      publicBaseUrl: r2.baseUrl,
      r2Config: {
        endpoint: r2.r2Endpoint,
        accessKeyId: 'test-access-key',
        secretAccessKey: 'test-secret-key',
        region: 'auto',
        service: 's3',
        publicBaseUrl: r2.baseUrl,
      },
      env: { INGEST_TOKEN: TEST_TOKEN },
    });

    assert.equal(summary.posted, true);
    assert.deepEqual(summary.importResult, {
      status: 'ok',
      setId: `${TEST_EXAM_KEY}:2026-paper-1`,
    });
    assert.equal(receivedPath, '/api/admin/import-mock-tests');
    assert.equal(receivedAuth, `Bearer ${TEST_TOKEN}`);
    const validated = validateCuratedPaperImportPayload(receivedBody);
    assert.equal(validated.paper.questions.length, 1);
  });
});

test('enforces strict --mode and --rule-version-id combinations', async (t) => {
  assert.throws(
    () => parseCliArgs(['--input', 'cropped.json', '--mode=rule-bound']),
    /--rule-version-id is required/,
  );
  assert.throws(
    () =>
      parseCliArgs([
        '--input',
        'cropped.json',
        '--mode=count-only',
        '--rule-version-id=sample-rule-v1',
      ]),
    /cannot be used when --mode is count-only/,
  );

  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);
  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'q1.png',
        optionACropPath: 'q1.png',
      }),
    ),
  );

  await assert.rejects(
    () =>
      processCroppedPaper({
        inputPath,
        dryRun: true,
        mode: 'rule-bound',
        env: {},
      }),
    /--rule-version-id is required/,
  );
  await assert.rejects(
    () =>
      processCroppedPaper({
        inputPath,
        dryRun: true,
        mode: 'count-only',
        ruleVersionId: 'sample-rule-v1',
        env: {},
      }),
    /cannot be used when --mode is count-only/,
  );
});

test('reports flaggedQuestions in dry-run, rejects blocking needsReview flags on upload unless --allow-flagged', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);

  const badTypeInput = path.join(dir, 'bad-flags.json');
  fs.writeFileSync(
    badTypeInput,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'q1.png',
        optionACropPath: 'q1.png',
        questionNeedsReview: false,
      }),
    ),
  );
  await assert.rejects(
    () =>
      processCroppedPaper({ inputPath: badTypeInput, dryRun: true, env: {} }),
    /needsReview must be an array of strings/,
  );

  const flaggedInput = path.join(dir, 'flagged.json');
  fs.writeFileSync(
    flaggedInput,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'q1.png',
        optionACropPath: 'q1.png',
        questionNeedsReview: ['diagram_crop_failed', 'ocr_low_confidence'],
      }),
    ),
  );

  const dryResult = await processCroppedPaper({
    inputPath: flaggedInput,
    dryRun: true,
    env: {},
  });
  assert.deepEqual(dryResult.summary.flaggedQuestions, [
    {
      id: `${TEST_PAPER_ID}-q1`,
      flags: ['diagram_crop_failed', 'ocr_low_confidence'],
    },
  ]);

  const r2 = await startRangeAndR2Server({
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
  });
  t.after(() => r2.close());

  const r2Config = {
    endpoint: r2.r2Endpoint,
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
    region: 'auto',
    service: 's3',
    publicBaseUrl: r2.baseUrl,
  };

  await withNodeEnv('test', async () => {
    await assert.rejects(
      () =>
        processCroppedPaper({
          inputPath: flaggedInput,
          uploadR2: true,
          dryRun: false,
          r2Config,
          publicBaseUrl: r2.baseUrl,
          env: {},
        }),
      /blocking needsReview flags.*diagram_crop_failed/,
    );
    assert.equal(r2.putCalls.length, 0);

    const allowed = await processCroppedPaper({
      inputPath: flaggedInput,
      uploadR2: true,
      allowFlagged: true,
      dryRun: false,
      r2Config,
      publicBaseUrl: r2.baseUrl,
      env: {},
    });
    assert.equal(allowed.summary.uploadR2, true);
    assert.equal(r2.putCalls.length, 1);
    assert.deepEqual(allowed.summary.flaggedQuestions, [
      {
        id: `${TEST_PAPER_ID}-q1`,
        flags: ['diagram_crop_failed', 'ocr_low_confidence'],
      },
    ]);
  });
});

test('omits orphaned diagramAlt when neither diagramUrl nor diagramSvg is present', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'opt-a.png'), PNG_1X1_A);
  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(
      buildCroppedJson({
        optionACropPath: 'opt-a.png',
        questionDiagramAlt: 'Orphaned question alt text',
        optionBDiagramAlt: 'Orphaned option alt text',
      }),
    ),
  );

  const { payload } = await processCroppedPaper({
    inputPath,
    dryRun: true,
    env: {},
  });

  const q = payload.paper.questions[0]!;
  assert.equal(Object.hasOwn(q, 'diagramAlt'), false);
  assert.equal(Object.hasOwn(q, 'diagramUrl'), false);
  assert.equal(Object.hasOwn(q, 'diagramSvg'), false);

  const optB = q.options[1]!;
  assert.deepEqual(Object.keys(optB).sort(), ['id', 'text']);
  assert.equal(Object.hasOwn(optB, 'diagramAlt'), false);
});

test('--post throws descriptive error when HTTP 200 returns non-JSON HTML', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);
  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'q1.png',
        optionACropPath: 'q1.png',
      }),
    ),
  );

  const r2 = await startRangeAndR2Server({
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
  });
  t.after(() => r2.close());

  const importUrl = 'http://127.0.0.1:8081';
  const expectedEndpoint = `${importUrl}/api/admin/import-mock-tests`;

  await withNodeEnv('test', async () => {
    await assert.rejects(
      () =>
        processCroppedPaper({
          inputPath,
          uploadR2: true,
          post: true,
          dryRun: false,
          importUrl,
          publicBaseUrl: r2.baseUrl,
          r2Config: {
            endpoint: r2.r2Endpoint,
            accessKeyId: 'test-access-key',
            secretAccessKey: 'test-secret-key',
            region: 'auto',
            service: 's3',
            publicBaseUrl: r2.baseUrl,
          },
          importFetchImpl: async () =>
            new Response('<html><body>Bad Gateway Proxy Page</body></html>', {
              status: 200,
              headers: { 'content-type': 'text/html' },
            }),
          env: { INGEST_TOKEN: TEST_TOKEN },
        }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, new RegExp(expectedEndpoint));
        assert.match(error.message, /200/);
        assert.match(error.message, /Bad Gateway Proxy Page/);
        return true;
      },
    );
  });
});

test('--post uses redirect: error and does not follow 307 redirect to another host', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);
  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'q1.png',
        optionACropPath: 'q1.png',
      }),
    ),
  );

  const r2 = await startRangeAndR2Server({
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
  });
  t.after(() => r2.close());

  let targetHits = 0;
  const targetServer = createServer((_req, res) => {
    targetHits += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'should-not-hit' }));
  });
  targetServer.listen(0, '127.0.0.1');
  await once(targetServer, 'listening');
  t.after(
    () => new Promise<void>((resolve) => targetServer.close(() => resolve())),
  );
  const targetAddr = targetServer.address();
  assert.ok(targetAddr && typeof targetAddr !== 'string');
  const targetUrl = `http://127.0.0.1:${targetAddr.port}/api/admin/import-mock-tests`;

  const redirectServer = createServer((_req, res) => {
    res.writeHead(307, { Location: targetUrl });
    res.end();
  });
  redirectServer.listen(0, '127.0.0.1');
  await once(redirectServer, 'listening');
  t.after(
    () => new Promise<void>((resolve) => redirectServer.close(() => resolve())),
  );
  const redirectAddr = redirectServer.address();
  assert.ok(redirectAddr && typeof redirectAddr !== 'string');
  const importUrl = `http://127.0.0.1:${redirectAddr.port}`;

  await withNodeEnv('test', async () => {
    await assert.rejects(() =>
      processCroppedPaper({
        inputPath,
        uploadR2: true,
        post: true,
        dryRun: false,
        importUrl,
        publicBaseUrl: r2.baseUrl,
        r2Config: {
          endpoint: r2.r2Endpoint,
          accessKeyId: 'test-access-key',
          secretAccessKey: 'test-secret-key',
          region: 'auto',
          service: 's3',
          publicBaseUrl: r2.baseUrl,
        },
        env: { INGEST_TOKEN: TEST_TOKEN },
      }),
    );
  });

  assert.equal(targetHits, 0);
});

test('--upload-r2 does not upload any crop when later question fails payload validation', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);

  const fixture = buildCroppedJson({
    questionCropPath: 'q1.png',
    optionACropPath: 'q1.png',
  });
  const questions = fixture.questions as Record<string, unknown>[];
  questions.push({
    id: `${TEST_PAPER_ID}-q3`,
    sourcePaperId: TEST_PAPER_ID,
    sourceQuestionNumber: 3,
    sectionId: 'core',
    topicId: 'circuits',
    language: 'en',
    prompt: 'Question with invalid answerSource.',
    options: [
      { id: 'a', text: 'One' },
      { id: 'b', text: 'Two' },
    ],
    correctOptionId: 'a',
    answerSource: 'not_a_real_source',
    explanation: 'Invalid source should fail validation before upload.',
  });

  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(inputPath, JSON.stringify(fixture));

  const r2 = await startRangeAndR2Server({
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
  });
  t.after(() => r2.close());

  await withNodeEnv('test', async () => {
    await assert.rejects(
      () =>
        processCroppedPaper({
          inputPath,
          uploadR2: true,
          dryRun: false,
          publicBaseUrl: r2.baseUrl,
          r2Config: {
            endpoint: r2.r2Endpoint,
            accessKeyId: 'test-access-key',
            secretAccessKey: 'test-secret-key',
            region: 'auto',
            service: 's3',
            publicBaseUrl: r2.baseUrl,
          },
          env: {},
        }),
      /answerSource/,
    );
  });

  assert.equal(r2.putCalls.length, 0);
  assert.equal(r2.headCalls.length, 0);
});

test('explicit publicBaseUrl overrides env.R2_PUBLIC_BASE_URL and rejects mismatch with r2Config.publicBaseUrl', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);
  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify(
      buildCroppedJson({
        questionCropPath: 'q1.png',
        optionACropPath: 'q1.png',
      }),
    ),
  );

  const r2 = await startRangeAndR2Server({
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
  });
  t.after(() => r2.close());

  const parsed = parseCliArgs(
    ['--input', inputPath, '--public-base-url', r2.baseUrl],
    { R2_PUBLIC_BASE_URL: 'https://wrong-env.example.com' },
  );
  assert.equal(parsed.publicBaseUrlExplicit, true);
  assert.equal(parsed.publicBaseUrl, r2.baseUrl);

  const parsedDefault = parseCliArgs(['--input', inputPath], {
    R2_PUBLIC_BASE_URL: 'https://env.example.com',
  });
  assert.equal(parsedDefault.publicBaseUrlExplicit, false);
  assert.equal(parsedDefault.publicBaseUrl, 'https://env.example.com');

  const expectedSha = sha256Hex(PNG_1X1_A);
  const expectedKey = `mock-diagrams/${TEST_EXAM_KEY}/${TEST_PAPER_ID}/${expectedSha}.png`;

  await withNodeEnv('test', async () => {
    const res = await processCroppedPaper({
      inputPath,
      uploadR2: true,
      dryRun: false,
      publicBaseUrl: r2.baseUrl,
      env: {
        R2_ENDPOINT: r2.r2Endpoint,
        R2_ACCESS_KEY_ID: 'test-access-key',
        R2_SECRET_ACCESS_KEY: 'test-secret-key',
        R2_PUBLIC_BASE_URL: 'https://wrong-env.example.com',
      },
    });
    assert.equal(
      res.payload.paper.questions[0]?.diagramUrl,
      `${r2.baseUrl}/${expectedKey}`,
    );
    assert.equal(
      res.summary.uploads[0]?.publicUrl,
      `${r2.baseUrl}/${expectedKey}`,
    );

    await assert.rejects(
      () =>
        processCroppedPaper({
          inputPath,
          uploadR2: true,
          dryRun: false,
          publicBaseUrl: 'https://explicit.example.com',
          r2Config: {
            endpoint: r2.r2Endpoint,
            accessKeyId: 'test-access-key',
            secretAccessKey: 'test-secret-key',
            publicBaseUrl: r2.baseUrl,
          },
          env: {},
        }),
      /Conflicting publicBaseUrl/,
    );
  });
});

test('treats null as absent for correctOptionId and correctOptionIds', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);
  const fixture = buildCroppedJson({
    questionCropPath: 'q1.png',
    optionACropPath: 'q1.png',
  });
  const questions = fixture.questions as Record<string, unknown>[];
  questions[0] = {
    ...questions[0],
    correctOptionId: 'a',
    correctOptionIds: null,
  };
  questions.push({
    id: `${TEST_PAPER_ID}-q2-msq`,
    sourcePaperId: TEST_PAPER_ID,
    sourceQuestionNumber: 2,
    sectionId: 'core',
    topicId: 'circuits',
    language: 'en',
    prompt: 'Select all correct statements.',
    options: [
      { id: 'a', text: 'Statement A' },
      { id: 'b', text: 'Statement B' },
      { id: 'c', text: 'Statement C' },
    ],
    correctOptionId: null,
    correctOptionIds: ['a', 'b'],
    answerSource: 'official_final',
    explanation: 'Both A and B hold.',
  });

  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(inputPath, JSON.stringify(fixture));

  const { payload } = await processCroppedPaper({
    inputPath,
    dryRun: true,
    env: {},
  });

  assert.equal(payload.paper.questions[0]?.correctOptionId, 'a');
  assert.equal(
    Object.hasOwn(payload.paper.questions[0]!, 'correctOptionIds'),
    false,
  );
  assert.deepEqual(payload.paper.questions[1]?.correctOptionIds, ['a', 'b']);
  assert.equal(
    Object.hasOwn(payload.paper.questions[1]!, 'correctOptionId'),
    false,
  );
});

test('rejects --import-url with embedded credentials, query string, or fragment', () => {
  assert.throws(
    () => isLoopbackImportUrl('http://user:pass@127.0.0.1:8081'),
    /credentials/,
  );
  assert.throws(
    () => isLoopbackImportUrl('http://127.0.0.1:8081?x=1'),
    /query string/,
  );
  assert.throws(
    () => isLoopbackImportUrl('http://127.0.0.1:8081#frag'),
    /fragment/,
  );
});

test('supports answerMatchMode="any" for single-choice OR-MCQ and omits "exact"', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);

  const fixture = buildCroppedJson({
    questionCropPath: 'q1.png',
    optionACropPath: 'q1.png',
  });
  const questions = fixture.questions as Record<string, unknown>[];
  questions[0] = {
    ...questions[0],
    answerMatchMode: 'exact',
  };
  questions.push({
    id: `${TEST_PAPER_ID}-q2-or`,
    sourcePaperId: TEST_PAPER_ID,
    sourceQuestionNumber: 2,
    sectionId: 'core',
    topicId: 'circuits',
    language: 'en',
    questionType: 'single-choice',
    prompt: 'Either A or D is accepted.',
    options: [
      { id: 'a', text: 'Option A' },
      { id: 'b', text: 'Option B' },
      { id: 'd', text: 'Option D' },
    ],
    answerMatchMode: 'any',
    correctOptionId: null,
    correctOptionIds: ['a', 'd'],
    answerSource: 'official_final',
    explanation: 'Both A and D are accepted by the official final key.',
  });

  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(inputPath, JSON.stringify(fixture));

  const { payload } = await processCroppedPaper({
    inputPath,
    dryRun: true,
    env: {},
  });

  const qExact = payload.paper.questions[0] as unknown as Record<
    string,
    unknown
  >;
  assert.equal(Object.hasOwn(qExact, 'answerMatchMode'), false);
  assert.equal(qExact.correctOptionId, 'a');

  const qOr = payload.paper.questions[1] as unknown as Record<string, unknown>;
  assert.equal(qOr.answerMatchMode, 'any');
  assert.deepEqual(qOr.correctOptionIds, ['a', 'd']);
  assert.equal(Object.hasOwn(qOr, 'correctOptionId'), false);
});

test('rejects invalid answerMatchMode="any" configurations before R2 upload', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);

  const cases: {
    name: string;
    override: Record<string, unknown>;
    pattern: RegExp;
  }[] = [
    {
      name: 'multi-select',
      override: {
        questionType: 'multi-select',
        correctOptionId: null,
        correctOptionIds: ['a', 'b'],
      },
      pattern: /requires questionType="single-choice"/,
    },
    {
      name: 'correctOptionId set',
      override: {
        questionType: 'single-choice',
        correctOptionId: 'a',
        correctOptionIds: ['a', 'b'],
      },
      pattern: /cannot specify correctOptionId/,
    },
    {
      name: 'fewer than 2 unique IDs',
      override: {
        questionType: 'single-choice',
        correctOptionId: null,
        correctOptionIds: ['a', 'a'],
      },
      pattern: /at least 2 unique correctOptionIds/,
    },
    {
      name: 'unknown option ID',
      override: {
        questionType: 'single-choice',
        correctOptionId: null,
        correctOptionIds: ['a', 'z'],
      },
      pattern: /unknown option id/,
    },
  ];

  const r2 = await startRangeAndR2Server({
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
  });
  t.after(() => r2.close());

  for (const tc of cases) {
    const fixture = buildCroppedJson({
      questionCropPath: 'q1.png',
      optionACropPath: 'q1.png',
    });
    const questions = fixture.questions as Record<string, unknown>[];
    questions[0] = {
      ...questions[0],
      answerMatchMode: 'any',
      ...tc.override,
    };
    const inputPath = path.join(dir, `${tc.name.replace(/\s+/g, '-')}.json`);
    fs.writeFileSync(inputPath, JSON.stringify(fixture));

    await withNodeEnv('test', async () => {
      await assert.rejects(
        () =>
          processCroppedPaper({
            inputPath,
            uploadR2: true,
            dryRun: false,
            publicBaseUrl: r2.baseUrl,
            r2Config: {
              endpoint: r2.r2Endpoint,
              accessKeyId: 'test-access-key',
              secretAccessKey: 'test-secret-key',
              region: 'auto',
              service: 's3',
              publicBaseUrl: r2.baseUrl,
            },
            env: {},
          }),
        tc.pattern,
      );
    });
  }

  assert.equal(r2.putCalls.length, 0);
  assert.equal(r2.headCalls.length, 0);
});

test('supports valid NAT questions with empty options and omits default answer fields', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);

  const fixture = buildCroppedJson({
    questionCropPath: 'q1.png',
    optionACropPath: 'q1.png',
  });
  const questions = fixture.questions as Record<string, unknown>[];
  questions.push({
    id: `${TEST_PAPER_ID}-q2-nat`,
    sourcePaperId: TEST_PAPER_ID,
    sourceQuestionNumber: 2,
    sectionId: 'core',
    topicId: 'circuits',
    language: 'en',
    questionType: 'nat',
    prompt: 'Calculate the equivalent resistance in ohms.',
    options: [],
    natMin: 13.8,
    natMax: 14.2,
    correctOptionId: null,
    correctOptionIds: null,
    answerMatchMode: 'exact',
    answerSource: 'official_final',
    explanation: 'Series-parallel reduction yields 14.0 ohms.',
  });

  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(inputPath, JSON.stringify(fixture));

  const { payload } = await processCroppedPaper({
    inputPath,
    dryRun: true,
    env: {},
  });

  const qNat = payload.paper.questions[1] as unknown as Record<string, unknown>;
  assert.equal(qNat.questionType, 'nat');
  assert.deepEqual(qNat.options, []);
  assert.equal(qNat.natMin, 13.8);
  assert.equal(qNat.natMax, 14.2);
  assert.equal(Object.hasOwn(qNat, 'correctOptionId'), false);
  assert.equal(Object.hasOwn(qNat, 'correctOptionIds'), false);
  assert.equal(Object.hasOwn(qNat, 'answerMatchMode'), false);
});

test('rejects invalid NAT drafts before R2 upload', async (t) => {
  const dir = createTempFixtureDir(t);
  fs.writeFileSync(path.join(dir, 'q1.png'), PNG_1X1_A);

  const cases: {
    name: string;
    natQuestion: Record<string, unknown>;
    pattern: RegExp;
  }[] = [
    {
      name: 'missing bounds',
      natQuestion: {
        questionType: 'nat',
        options: [],
        natMin: 10,
      },
      pattern: /finite numbers for NAT/,
    },
    {
      name: 'inverted bounds',
      natQuestion: {
        questionType: 'nat',
        options: [],
        natMin: 15,
        natMax: 10,
      },
      pattern: /must be <= natMax/,
    },
    {
      name: 'options present',
      natQuestion: {
        questionType: 'nat',
        options: [{ id: 'a', text: '10' }],
        natMin: 10,
        natMax: 10,
      },
      pattern: /options must be empty for NAT/,
    },
    {
      name: 'correctOptionId set',
      natQuestion: {
        questionType: 'nat',
        options: [],
        natMin: 10,
        natMax: 10,
        correctOptionId: 'a',
      },
      pattern: /cannot set correctOptionId/,
    },
    {
      name: 'nat bounds on mcq',
      natQuestion: {
        questionType: 'single-choice',
        options: [
          { id: 'a', text: '1' },
          { id: 'b', text: '2' },
        ],
        correctOptionId: 'a',
        natMin: 1,
        natMax: 2,
      },
      pattern: /only allowed on NAT/,
    },
  ];

  const r2 = await startRangeAndR2Server({
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
  });
  t.after(() => r2.close());

  for (const tc of cases) {
    const fixture = buildCroppedJson({
      questionCropPath: 'q1.png',
      optionACropPath: 'q1.png',
    });
    const questions = fixture.questions as Record<string, unknown>[];
    questions.push({
      id: `${TEST_PAPER_ID}-q2-bad-nat`,
      sourcePaperId: TEST_PAPER_ID,
      sourceQuestionNumber: 2,
      sectionId: 'core',
      topicId: 'circuits',
      language: 'en',
      prompt: 'Invalid NAT test question.',
      answerSource: 'official_final',
      explanation: '',
      ...tc.natQuestion,
    });

    const inputPath = path.join(dir, `${tc.name.replace(/\s+/g, '-')}.json`);
    fs.writeFileSync(inputPath, JSON.stringify(fixture));

    await withNodeEnv('test', async () => {
      await assert.rejects(
        () =>
          processCroppedPaper({
            inputPath,
            uploadR2: true,
            dryRun: false,
            publicBaseUrl: r2.baseUrl,
            r2Config: {
              endpoint: r2.r2Endpoint,
              accessKeyId: 'test-access-key',
              secretAccessKey: 'test-secret-key',
              region: 'auto',
              service: 's3',
              publicBaseUrl: r2.baseUrl,
            },
            env: {},
          }),
        tc.pattern,
      );
    });
  }

  assert.equal(r2.putCalls.length, 0);
  assert.equal(r2.headCalls.length, 0);
});

test('the payload carries the checked-in rule of the stage and requested cycle', async (t) => {
  const inputPath = path.join(createTempFixtureDir(t), 'cropped.json');
  const raw = buildCroppedJson() as {
    exam: { examKey: string };
    sourcePaper: { stageId: string; paperTypeId: string };
    questions: { options: { text: string }[] }[];
  };
  raw.questions[0]!.options[0]!.text = 'A square wave';
  raw.exam.examKey = 'rrb-ntpc-graduate';
  raw.sourcePaper.stageId = 'cbt-2';
  fs.writeFileSync(inputPath, JSON.stringify(raw));
  const { payload } = await processCroppedPaper({
    inputPath,
    dryRun: true,
    env: {},
  });
  assert.equal(payload.mode, 'count-only');
  assert.equal(payload.rule?.id, 'rrb-ntpc-graduate-cbt-2-2025-v1');

  raw.exam.examKey = 'gate-ee';
  raw.sourcePaper.stageId = 'gate-ee';
  raw.sourcePaper.paperTypeId = 'ee';
  fs.writeFileSync(inputPath, JSON.stringify(raw));
  const requested = await processCroppedPaper({
    inputPath,
    dryRun: true,
    mode: 'rule-bound',
    ruleVersionId: 'gate-ee-2026-v1',
    env: {},
  });
  assert.equal(requested.payload.rule?.id, 'gate-ee-2026-v1');
});

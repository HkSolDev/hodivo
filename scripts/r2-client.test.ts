import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import {
  BLOCKED_AGGREGATOR_HOSTS,
  MAX_DIAGRAM_IMAGE_BYTES,
  R2CopyError,
  assertOfficialPdfUrl,
  buildDiagramR2Key,
  buildPaperR2Key,
  buildR2PublicUrl,
  copyR2Object,
  detectDiagramImageFormat,
  encodeR2CopySource,
  headR2Object,
  isBlockedAggregatorUrl,
  matchesExistingR2Hash,
  resolveR2Config,
  sanitizeOfficialUrl,
  sha256Hex,
  signS3Request,
  uploadDiagramImageToR2,
  uploadPdfToR2,
} from '../src/lib/r2-client.js';
import { createSyntheticPdf } from '../tests/e2e/helpers/pdf-fixtures.js';
import { startRangeAndR2Server } from '../tests/e2e/helpers/range-r2-server.js';

function md5Hex(buf: Buffer): string {
  return createHash('md5').update(buf).digest('hex');
}

test('official URL validation reuses BLOCKED_AGGREGATOR_HOSTS and rejects credentials or bad schemes', () => {
  assert.ok(BLOCKED_AGGREGATOR_HOSTS.includes('sarkariresult'));
  assert.ok(BLOCKED_AGGREGATOR_HOSTS.includes('testbook'));
  assert.equal(
    isBlockedAggregatorUrl('https://www.sarkariresult.com/paper.pdf'),
    true,
  );
  assert.equal(
    sanitizeOfficialUrl('https://www.upsc.gov.in/uploads/nda-2026.pdf'),
    'https://www.upsc.gov.in/uploads/nda-2026.pdf',
  );

  assert.equal(
    assertOfficialPdfUrl('https://www.upsc.gov.in/uploads/paper.pdf'),
    'https://www.upsc.gov.in/uploads/paper.pdf',
  );
  assert.equal(
    assertOfficialPdfUrl('http://jkssb.nic.in/doc.pdf'),
    'http://jkssb.nic.in/doc.pdf',
  );

  for (const blocked of BLOCKED_AGGREGATOR_HOSTS) {
    const candidate = blocked.includes('.')
      ? `https://${blocked}/paper.pdf`
      : `https://www.${blocked}.com/paper.pdf`;
    assert.throws(
      () => assertOfficialPdfUrl(candidate, 'questionPaperOfficialUrl'),
      /blocked|aggregator/i,
    );
  }

  for (const bad of [
    '',
    '   ',
    null,
    'https://user:pass@upsc.gov.in/paper.pdf',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'not-a-url',
  ]) {
    assert.throws(() => assertOfficialPdfUrl(bad, 'paperUrl'));
  }
});

test('buildPaperR2Key, buildR2PublicUrl, and resolveR2Config enforce safe keys and clean URLs', () => {
  assert.equal(
    buildPaperR2Key('UPSC NDA & NA', 'NDA (I) 2026 Maths', 'question-paper'),
    'papers/upsc-nda-na/nda-i-2026-maths-question-paper.pdf',
  );
  assert.equal(
    buildPaperR2Key('JKSSB Driver', '2025 Set A', 'answer-key'),
    'papers/jkssb-driver/2025-set-a-answer-key.pdf',
  );
  assert.throws(() => buildPaperR2Key('---', 'valid', 'question-paper'));
  assert.throws(() => buildPaperR2Key('upsc-nda', '---', 'answer-key'));

  assert.equal(
    buildR2PublicUrl('papers/upsc-nda/2026-maths.pdf'),
    'https://files.hodivo.app/papers/upsc-nda/2026-maths.pdf',
  );
  assert.equal(
    buildR2PublicUrl('papers/upsc-nda/2026-maths.pdf', 'https://cdn.example/'),
    'https://cdn.example/papers/upsc-nda/2026-maths.pdf',
  );
  assert.throws(() => buildR2PublicUrl('/leading-slash.pdf'));
  assert.throws(() => buildR2PublicUrl('papers/../secret.pdf'));
  assert.throws(() => buildR2PublicUrl('papers\\bad.pdf'));

  const derived = resolveR2Config({
    R2_ACCOUNT_ID: 'acc123',
    R2_BUCKET: 'hodivo-papers',
    R2_ACCESS_KEY_ID: 'ak-id',
    R2_SECRET_ACCESS_KEY: 'sk-secret',
  });
  assert.equal(derived.endpoint, 'https://acc123.r2.cloudflarestorage.com');
  assert.equal(derived.region, 'auto');
  assert.equal(derived.publicBaseUrl, 'https://files.hodivo.app');

  assert.throws(() => resolveR2Config({}), /R2_ENDPOINT|R2_ACCOUNT_ID/i);
});

test('signS3Request signs SigV4 headers and uploadPdfToR2 uploads PDFs supporting HTTP 206 Range reads', async (t) => {
  const server = await startRangeAndR2Server({
    bucket: 'hodivo-papers',
    accessKeyId: 'test-key-id',
    secretAccessKey: 'super-secret-value-never-leak',
    region: 'auto',
    service: 's3',
  });
  t.after(() => server.close());

  const config = {
    endpoint: server.r2Endpoint,
    bucket: 'hodivo-papers',
    accessKeyId: 'test-key-id',
    secretAccessKey: 'super-secret-value-never-leak',
    region: 'auto',
    service: 's3',
    publicBaseUrl: server.baseUrl,
  };

  const sampleHeaders = signS3Request({
    method: 'PUT',
    url: new URL(`${server.r2Endpoint}/hodivo-papers/papers/test.pdf`),
    headers: { 'content-type': 'application/pdf' },
    payloadSha256: sha256Hex(Buffer.from('%PDF-1.4')),
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    now: new Date('2026-12-03T12:00:00Z'),
  });
  assert.match(sampleHeaders.authorization, /^AWS4-HMAC-SHA256 Credential=/);
  assert.equal(sampleHeaders['x-amz-date'], '20261203T120000Z');

  const pdf = createSyntheticPdf(2);
  const key = buildPaperR2Key('UPSC NDA', '2026 NDA 1 Maths', 'question-paper');
  const sourceSha256 = sha256Hex(Buffer.from('raw-source-bytes'));

  const uploaded = await uploadPdfToR2({
    config,
    key,
    body: pdf,
    sourceSha256,
  });

  assert.equal(uploaded.skipped, false);
  assert.equal(uploaded.key, key);
  assert.equal(uploaded.sha256, sha256Hex(pdf));
  assert.equal(uploaded.sizeBytes, pdf.length);
  assert.equal(uploaded.publicUrl, `${server.baseUrl}/${key}`);

  assert.equal(server.headCalls.length, 1);
  assert.equal(server.putCalls.length, 1);
  assert.equal(server.putCalls[0].contentType, 'application/pdf');
  assert.equal(
    server.putCalls[0].cacheControl,
    'public, max-age=31536000, immutable',
  );
  const stored = server.getObject(key);
  assert.ok(stored);
  assert.equal(stored.headers['x-amz-meta-sha256'], uploaded.sha256);
  assert.equal(stored.headers['x-amz-meta-source-sha256'], sourceSha256);

  const rangeRes = await fetch(uploaded.publicUrl, {
    headers: { Range: 'bytes=0-63' },
  });
  assert.equal(rangeRes.status, 206);
  assert.deepEqual(
    Buffer.from(await rangeRes.arrayBuffer()),
    pdf.subarray(0, 64),
  );

  await assert.rejects(
    () =>
      uploadPdfToR2({
        config: {
          ...config,
          secretAccessKey: 'wrong-secret-must-not-appear',
        },
        key: 'papers/upsc-nda/wrong-sig.pdf',
        body: pdf,
        force: true,
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /403|SignatureDoesNotMatch/i);
      assert.equal(err.message.includes('wrong-secret-must-not-appear'), false);
      return true;
    },
  );

  await assert.rejects(
    () =>
      uploadPdfToR2({
        config,
        key: 'papers/upsc-nda/not-a-pdf.pdf',
        body: Buffer.from('<html>not a pdf</html>', 'utf8'),
      }),
    /PDF/i,
  );
});

test('HEAD SHA-256 and ETag skip check skips redundant PUTs unless hash differs or force is true', async (t) => {
  const server = await startRangeAndR2Server({
    bucket: 'hodivo-papers',
    accessKeyId: 'k1',
    secretAccessKey: 's1',
    region: 'auto',
    service: 's3',
  });
  t.after(() => server.close());

  const config = {
    endpoint: server.r2Endpoint,
    bucket: 'hodivo-papers',
    accessKeyId: 'k1',
    secretAccessKey: 's1',
    region: 'auto',
    service: 's3',
    publicBaseUrl: 'https://files.hodivo.app',
  };

  const pdf = createSyntheticPdf(1);
  const key = buildPaperR2Key('SSC CGL', '2026 Tier 1', 'answer-key');

  const first = await uploadPdfToR2({ config, key, body: pdf });
  assert.equal(first.skipped, false);
  assert.equal(server.putCalls.length, 1);

  const second = await uploadPdfToR2({ config, key, body: pdf });
  assert.equal(second.skipped, true);
  assert.equal(second.publicUrl, `https://files.hodivo.app/${key}`);
  assert.equal(server.putCalls.length, 1);
  assert.equal(server.headCalls.length, 2);

  const forced = await uploadPdfToR2({ config, key, body: pdf, force: true });
  assert.equal(forced.skipped, false);
  assert.equal(server.putCalls.length, 2);

  // Dedicated mock server verifying x-amz-meta-sha256 & x-amz-meta-source-sha256 skip even when ETag differs
  let headMetaSha = sha256Hex(pdf);
  let headSourceSha = sha256Hex(Buffer.from('raw-source-1'));
  let mockPutCount = 0;

  const mockR2 = createServer((req, res) => {
    if (req.method === 'HEAD') {
      res.writeHead(200, {
        etag: '"00000000000000000000000000000000"',
        'content-length': String(pdf.length),
        ...(headMetaSha ? { 'x-amz-meta-sha256': headMetaSha } : {}),
        ...(headSourceSha ? { 'x-amz-meta-source-sha256': headSourceSha } : {}),
      });
      res.end();
      return;
    }
    if (req.method === 'PUT') {
      mockPutCount += 1;
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { etag: `"${md5Hex(pdf)}"` });
        res.end();
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  mockR2.listen(0, '127.0.0.1');
  await once(mockR2, 'listening');
  t.after(
    () =>
      new Promise<void>((resolve) => {
        mockR2.close(() => resolve());
      }),
  );

  const addr = mockR2.address();
  assert.ok(addr && typeof addr !== 'string');
  const mockConfig = {
    ...config,
    endpoint: `http://127.0.0.1:${addr.port}`,
  };

  const headRes = await headR2Object(mockConfig, key);
  assert.equal(headRes.exists, true);
  assert.equal(headRes.sha256, sha256Hex(pdf));
  assert.equal(
    matchesExistingR2Hash(headRes, sha256Hex(pdf), md5Hex(pdf)),
    true,
  );

  const skipByMeta = await uploadPdfToR2({
    config: mockConfig,
    key,
    body: pdf,
  });
  assert.equal(skipByMeta.skipped, true);
  assert.equal(mockPutCount, 0);

  headMetaSha = 'different-sha';
  const skipBySourceMeta = await uploadPdfToR2({
    config: mockConfig,
    key,
    body: pdf,
    sourceSha256: headSourceSha,
  });
  assert.equal(skipBySourceMeta.skipped, true);
  assert.equal(mockPutCount, 0);

  headSourceSha = 'other-source-sha';
  const overwriteOnMismatch = await uploadPdfToR2({
    config: mockConfig,
    key,
    body: pdf,
    sourceSha256: sha256Hex(Buffer.from('raw-source-1')),
  });
  assert.equal(overwriteOnMismatch.skipped, false);
  assert.equal(mockPutCount, 1);
});

const PNG_SAMPLE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52,
]);
const WEBP_SAMPLE = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from('VP8 ', 'ascii'),
]);
const JPEG_SAMPLE = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

test('detectDiagramImageFormat validates real magic bytes and rejects non-images', () => {
  assert.deepEqual(detectDiagramImageFormat(PNG_SAMPLE), {
    ext: 'png',
    contentType: 'image/png',
  });
  assert.deepEqual(detectDiagramImageFormat(new Uint8Array(WEBP_SAMPLE)), {
    ext: 'webp',
    contentType: 'image/webp',
  });
  assert.deepEqual(detectDiagramImageFormat(JPEG_SAMPLE), {
    ext: 'jpg',
    contentType: 'image/jpeg',
  });

  const invalidPayloads = [
    Buffer.alloc(0),
    Buffer.from([0x89, 0x50, 0x4e, 0x47]), // truncated PNG header
    Buffer.from('RIFF\x00\x00\x00\x00WAVE', 'latin1'), // RIFF but not WEBP
    Buffer.from('RIFF\x00\x00\x00\x00WEB', 'latin1'), // truncated WEBP
    Buffer.from([0xff, 0xd8]), // truncated JPEG
    Buffer.from('%PDF-1.4\n%synthetic', 'utf8'),
    Buffer.from('<html><body>fake</body></html>', 'utf8'),
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8'),
  ];

  for (const payload of invalidPayloads) {
    assert.throws(
      () => detectDiagramImageFormat(payload),
      /not a valid PNG, WebP, or JPEG image/i,
    );
  }
});

test('buildDiagramR2Key normalizes segments and validates 64-char hex sha256', () => {
  const sampleSha = sha256Hex(PNG_SAMPLE);
  assert.equal(
    buildDiagramR2Key(
      'UPSC NDA & NA',
      'NDA (I) 2026 Set A',
      `  ${sampleSha.toUpperCase()}  `,
      'png',
    ),
    `mock-diagrams/upsc-nda-na/nda-i-2026-set-a/${sampleSha}.png`,
  );
  assert.equal(
    buildDiagramR2Key('SSC CGL', '2026-tier-1', sampleSha, 'webp'),
    `mock-diagrams/ssc-cgl/2026-tier-1/${sampleSha}.webp`,
  );
  assert.equal(
    buildDiagramR2Key('RRB NTPC', '2025 shift 2', sampleSha, 'jpg'),
    `mock-diagrams/rrb-ntpc/2025-shift-2/${sampleSha}.jpg`,
  );

  assert.throws(() =>
    buildDiagramR2Key('---', 'valid-paper', sampleSha, 'png'),
  );
  assert.throws(() => buildDiagramR2Key('upsc-nda', '---', sampleSha, 'png'));
  assert.throws(() => buildDiagramR2Key('upsc-nda', 'paper', '', 'png'));
  assert.throws(() =>
    buildDiagramR2Key('upsc-nda', 'paper', sampleSha.slice(0, 63), 'png'),
  );
  assert.throws(() =>
    buildDiagramR2Key('upsc-nda', 'paper', `${sampleSha}0`, 'png'),
  );
  assert.throws(() =>
    buildDiagramR2Key('upsc-nda', 'paper', `g${sampleSha.slice(1)}`, 'png'),
  );
  for (const badExt of ['svg', 'jpeg', 'gif', '', 'PNG']) {
    assert.throws(
      () =>
        buildDiagramR2Key(
          'upsc-nda',
          'paper',
          sampleSha,
          badExt as unknown as Parameters<typeof buildDiagramR2Key>[3],
        ),
      /extension must be one of/i,
    );
  }
});

test('uploadDiagramImageToR2 uploads verified images, skips duplicates, and rejects bad inputs', async (t) => {
  const server = await startRangeAndR2Server({
    bucket: 'hodivo-papers',
    accessKeyId: 'diagram-key-id',
    secretAccessKey: 'diagram-secret-never-leak',
    region: 'auto',
    service: 's3',
  });
  t.after(() => server.close());

  const config = {
    endpoint: server.r2Endpoint,
    bucket: 'hodivo-papers',
    accessKeyId: 'diagram-key-id',
    secretAccessKey: 'diagram-secret-never-leak',
    region: 'auto',
    service: 's3',
    publicBaseUrl: server.baseUrl,
  };

  assert.equal(MAX_DIAGRAM_IMAGE_BYTES, 2 * 1024 * 1024);

  const sourceSha256 = sha256Hex(Buffer.from('source-page-pdf'));
  const samples = [
    { body: PNG_SAMPLE, ext: 'png', contentType: 'image/png' },
    { body: WEBP_SAMPLE, ext: 'webp', contentType: 'image/webp' },
    { body: JPEG_SAMPLE, ext: 'jpg', contentType: 'image/jpeg' },
  ] as const;

  for (const [idx, sample] of samples.entries()) {
    const sha = sha256Hex(sample.body);
    const key = buildDiagramR2Key('UPSC NDA', '2026 Maths', sha, sample.ext);

    const uploaded = await uploadDiagramImageToR2({
      config,
      key,
      body: sample.body,
      sha256: ` ${sha.toUpperCase()} `,
      sourceSha256,
    });

    assert.equal(uploaded.skipped, false);
    assert.equal(uploaded.key, key);
    assert.equal(uploaded.sha256, sha);
    assert.equal(uploaded.sizeBytes, sample.body.length);
    assert.equal(uploaded.contentType, sample.contentType);
    assert.equal(uploaded.ext, sample.ext);
    assert.equal(uploaded.publicUrl, `${server.baseUrl}/${key}`);

    const putCall = server.putCalls[idx];
    assert.equal(putCall.contentType, sample.contentType);
    assert.equal(putCall.cacheControl, 'public, max-age=31536000, immutable');
    const stored = server.getObject(key);
    assert.ok(stored);
    assert.equal(stored.headers['x-amz-meta-sha256'], sha);
    assert.equal(stored.headers['x-amz-meta-source-sha256'], sourceSha256);
  }

  const pngSha = sha256Hex(PNG_SAMPLE);
  const pngKey = buildDiagramR2Key('UPSC NDA', '2026 Maths', pngSha, 'png');
  const putCountBeforeSkip = server.putCalls.length;

  const skipped = await uploadDiagramImageToR2({
    config,
    key: pngKey,
    body: PNG_SAMPLE,
  });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.contentType, 'image/png');
  assert.equal(skipped.ext, 'png');
  assert.equal(server.putCalls.length, putCountBeforeSkip);

  const forced = await uploadDiagramImageToR2({
    config,
    key: pngKey,
    body: PNG_SAMPLE,
    force: true,
  });
  assert.equal(forced.skipped, false);
  assert.equal(server.putCalls.length, putCountBeforeSkip + 1);

  await assert.rejects(
    () =>
      uploadDiagramImageToR2({
        config,
        key: pngKey,
        body: Buffer.alloc(0),
      }),
    /empty/i,
  );

  await assert.rejects(
    () =>
      uploadDiagramImageToR2({
        config,
        key: pngKey,
        body: PNG_SAMPLE,
        maxBytes: PNG_SAMPLE.length - 1,
      }),
    /exceeds limit/i,
  );

  await assert.rejects(
    () =>
      uploadDiagramImageToR2({
        config,
        key: pngKey,
        body: PNG_SAMPLE,
        sha256: '0'.repeat(64),
      }),
    /sha256 mismatch/i,
  );

  await assert.rejects(
    () =>
      uploadDiagramImageToR2({
        config,
        key: 'mock-diagrams/upsc-nda/2026-maths/fake.png',
        body: Buffer.from('%PDF-1.4\nnot-an-image', 'utf8'),
      }),
    /not a valid PNG, WebP, or JPEG image/i,
  );

  for (const [key, body] of [
    [`mock-diagrams/upsc-nda/2026-maths/${pngSha}.jpg`, PNG_SAMPLE],
    [`mock-diagrams/upsc-nda/2026-maths/${pngSha}.webp`, JPEG_SAMPLE],
    [`mock-diagrams/upsc-nda/2026-maths/${pngSha}`, PNG_SAMPLE],
    [`mock-diagrams/dir.png/${pngSha}`, PNG_SAMPLE],
  ] as const) {
    await assert.rejects(
      () => uploadDiagramImageToR2({ config, key, body }),
      /does not match detected image format/i,
    );
  }
});

test('headR2Object and uploadObjectToR2 refuse HTTP 307 redirects on HEAD and PUT', async (t) => {
  let targetHits = 0;
  const redirectTarget = createServer((req, res) => {
    targetHits += 1;
    req.resume();
    req.on('end', () => {
      res.writeHead(200);
      res.end();
    });
  });
  redirectTarget.listen(0, '127.0.0.1');
  await once(redirectTarget, 'listening');
  t.after(
    () =>
      new Promise<void>((resolve) => {
        redirectTarget.close(() => resolve());
      }),
  );
  const targetAddr = redirectTarget.address();
  assert.ok(targetAddr && typeof targetAddr !== 'string');
  const targetUrl = `http://127.0.0.1:${targetAddr.port}/sink`;

  const redirectMethods: string[] = [];
  const redirector = createServer((req, res) => {
    redirectMethods.push(req.method ?? 'UNKNOWN');
    req.resume();
    req.on('end', () => {
      res.writeHead(307, { location: targetUrl });
      res.end();
    });
  });
  redirector.listen(0, '127.0.0.1');
  await once(redirector, 'listening');
  t.after(
    () =>
      new Promise<void>((resolve) => {
        redirector.close(() => resolve());
      }),
  );
  const redirectorAddr = redirector.address();
  assert.ok(redirectorAddr && typeof redirectorAddr !== 'string');

  const config = {
    endpoint: `http://127.0.0.1:${redirectorAddr.port}`,
    bucket: 'hodivo-papers',
    accessKeyId: 'redirect-key',
    secretAccessKey: 'redirect-secret',
    region: 'auto',
    service: 's3',
    publicBaseUrl: 'https://files.hodivo.app',
  };

  const pngSha = sha256Hex(PNG_SAMPLE);
  const key = buildDiagramR2Key('UPSC NDA', '2026 Maths', pngSha, 'png');

  await assert.rejects(() =>
    uploadDiagramImageToR2({
      config,
      key,
      body: PNG_SAMPLE,
      force: false,
    }),
  );
  assert.deepEqual(redirectMethods, ['HEAD']);
  assert.equal(targetHits, 0);

  await assert.rejects(() =>
    uploadDiagramImageToR2({
      config,
      key,
      body: PNG_SAMPLE,
      force: true,
    }),
  );
  assert.deepEqual(redirectMethods, ['HEAD', 'PUT']);
  assert.equal(targetHits, 0);
});

test('encodeR2CopySource encodes bucket and key segments and rejects missing bucket or unsafe keys', () => {
  assert.equal(
    encodeR2CopySource('private-artwork', 'draft/user 1/my file+v1.json'),
    '/private-artwork/draft/user%201/my%20file%2Bv1.json',
  );
  assert.equal(
    encodeR2CopySource('bucket with space', 'a/b%20c/d.json'),
    '/bucket%20with%20space/a/b%2520c/d.json',
  );

  assert.throws(() => encodeR2CopySource(undefined, 'a/b.json'), /bucket/i);
  assert.throws(() => encodeR2CopySource('   ', 'a/b.json'), /bucket/i);
  assert.throws(() => encodeR2CopySource('bucket', '/leading.json'));
  assert.throws(() => encodeR2CopySource('bucket', 'a/../b.json'));
  assert.throws(() => encodeR2CopySource('bucket', 'a\\b.json'));
});

test('copyR2Object signs PUT with x-amz-copy-source and handles success, HTTP errors, and embedded XML errors', async () => {
  const config = {
    endpoint: 'https://r2.example.test',
    bucket: 'private-artwork',
    accessKeyId: 'test-access-key',
    secretAccessKey: 'super-secret-copy-key-never-leak',
    region: 'auto',
    service: 's3',
  };

  let capturedMethod = '';
  let capturedUrl = '';
  let capturedRedirect = '';
  let capturedHeaders: Record<string, string> = {};

  const okFetch: typeof fetch = async (input, init) => {
    capturedMethod = init?.method ?? '';
    capturedUrl = String(input);
    capturedRedirect = init?.redirect ?? '';
    capturedHeaders = Object.fromEntries(new Headers(init?.headers).entries());
    return new Response(
      '<CopyObjectResult><LastModified>2026-12-24T00:00:00.000Z</LastModified><ETag>"etag123"</ETag></CopyObjectResult>',
      { status: 200 },
    );
  };

  await copyR2Object(
    config,
    'draft/u1/rev 1.json',
    'campaign/u1/artwork.json',
    {
      fetchImpl: okFetch,
    },
  );

  assert.equal(capturedMethod, 'PUT');
  assert.equal(
    capturedUrl,
    'https://r2.example.test/private-artwork/campaign/u1/artwork.json',
  );
  assert.equal(capturedRedirect, 'error');
  assert.equal(
    capturedHeaders['x-amz-copy-source'],
    '/private-artwork/draft/u1/rev%201.json',
  );
  assert.equal(capturedHeaders['x-amz-content-sha256'], sha256Hex(''));
  assert.match(
    capturedHeaders.authorization,
    /SignedHeaders=[^,]*x-amz-copy-source/,
  );

  // HTTP error with XML Code/Message and no secret leak
  await assert.rejects(
    () =>
      copyR2Object(
        config,
        'draft/u1/missing.json',
        'campaign/u1/artwork.json',
        {
          fetchImpl: async () =>
            new Response(
              '<Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>',
              { status: 404 },
            ),
        },
      ),
    (err: unknown) => {
      assert.ok(err instanceof R2CopyError);
      assert.equal(err.status, 404);
      assert.equal(err.code, 'NoSuchKey');
      assert.equal(err.message.includes(config.secretAccessKey), false);
      return true;
    },
  );

  // 503 HTTP error
  await assert.rejects(
    () =>
      copyR2Object(config, 'draft/u1/rev.json', 'campaign/u1/artwork.json', {
        fetchImpl: async () =>
          new Response(
            '<Error><Code>ServiceUnavailable</Code><Message>Slow down</Message></Error>',
            { status: 503 },
          ),
      }),
    (err: unknown) => {
      assert.ok(err instanceof R2CopyError);
      assert.equal(err.status, 503);
      assert.equal(err.code, 'ServiceUnavailable');
      return true;
    },
  );

  // HTTP 200 containing embedded <Error> XML
  await assert.rejects(
    () =>
      copyR2Object(config, 'draft/u1/rev.json', 'campaign/u1/artwork.json', {
        fetchImpl: async () =>
          new Response(
            '<?xml version="1.0"?><Error><Code>InternalError</Code><Message>Copy failed mid-stream</Message></Error>',
            { status: 200 },
          ),
      }),
    (err: unknown) => {
      assert.ok(err instanceof R2CopyError);
      assert.equal(err.status, 200);
      assert.equal(err.code, 'InternalError');
      return true;
    },
  );

  // HTTP 200 missing <CopyObjectResult>
  await assert.rejects(
    () =>
      copyR2Object(config, 'draft/u1/rev.json', 'campaign/u1/artwork.json', {
        fetchImpl: async () =>
          new Response('<UnknownResponse />', { status: 200 }),
      }),
    (err: unknown) => {
      assert.ok(err instanceof R2CopyError);
      assert.equal(err.status, 200);
      assert.equal(err.code, undefined);
      return true;
    },
  );
});

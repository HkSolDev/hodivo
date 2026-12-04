import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import {
  BLOCKED_AGGREGATOR_HOSTS,
  assertOfficialPdfUrl,
  buildPaperR2Key,
  buildR2PublicUrl,
  headR2Object,
  isBlockedAggregatorUrl,
  matchesExistingR2Hash,
  resolveR2Config,
  sanitizeOfficialUrl,
  sha256Hex,
  signS3Request,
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

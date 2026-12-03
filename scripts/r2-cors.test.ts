import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { validateR2CorsConfig } from '../src/lib/r2-client.js';
import { createSyntheticPdf } from '../tests/e2e/helpers/pdf-fixtures.js';
import { startRangeAndR2Server } from '../tests/e2e/helpers/range-r2-server.js';

const CORS_CONFIG_PATH = path.resolve(process.cwd(), 'deployment/r2-cors.json');

test('deployment/r2-cors.json matches the frozen files.hodivo.app Range CORS contract', async () => {
  const rawText = await readFile(CORS_CONFIG_PATH, 'utf8');
  const parsed: unknown = JSON.parse(rawText);

  assert.ok(Array.isArray(parsed), 'r2-cors.json must be a JSON array');
  assert.equal(parsed.length, 1, 'r2-cors.json should contain one CORS rule');

  const rule = parsed[0] as Record<string, unknown>;
  assert.deepEqual(Object.keys(rule).sort(), [
    'AllowedHeaders',
    'AllowedMethods',
    'AllowedOrigins',
    'ExposeHeaders',
  ]);
  assert.deepEqual(rule.AllowedOrigins, [
    'https://hodivo.app',
    'http://localhost:3000',
  ]);
  assert.deepEqual(rule.AllowedMethods, ['GET', 'HEAD']);
  assert.deepEqual(rule.AllowedHeaders, ['Range', 'Content-Type']);
  assert.deepEqual(rule.ExposeHeaders, [
    'Content-Length',
    'Content-Range',
    'Accept-Ranges',
    'ETag',
  ]);

  const validated = validateR2CorsConfig(parsed);
  assert.equal(validated.length, 1);
  assert.deepEqual(validated[0].AllowedOrigins, [
    'https://hodivo.app',
    'http://localhost:3000',
  ]);
});

test('validateR2CorsConfig rejects wildcards, mutating methods, and missing Range headers', () => {
  assert.throws(
    () =>
      validateR2CorsConfig([
        {
          AllowedOrigins: ['*'],
          AllowedMethods: ['GET', 'HEAD'],
          AllowedHeaders: ['Range', 'Content-Type'],
          ExposeHeaders: [
            'Content-Length',
            'Content-Range',
            'Accept-Ranges',
            'ETag',
          ],
        },
      ]),
    /wildcard|AllowedOrigins/i,
  );

  assert.throws(
    () =>
      validateR2CorsConfig([
        {
          AllowedOrigins: ['https://hodivo.app', 'http://localhost:3000'],
          AllowedMethods: ['GET', 'HEAD', 'PUT'],
          AllowedHeaders: ['Range', 'Content-Type'],
          ExposeHeaders: [
            'Content-Length',
            'Content-Range',
            'Accept-Ranges',
            'ETag',
          ],
        },
      ]),
    /AllowedMethods|PUT/i,
  );

  assert.throws(
    () =>
      validateR2CorsConfig([
        {
          AllowedOrigins: ['https://hodivo.app', 'http://localhost:3000'],
          AllowedMethods: ['GET', 'HEAD'],
          AllowedHeaders: ['Content-Type'],
          ExposeHeaders: ['Content-Length', 'ETag'],
        },
      ]),
    /Range|Accept-Ranges|AllowedHeaders|ExposeHeaders/i,
  );
});

test('deployment/r2-cors.json enforces allowed origins, methods, and Range exposure against Range R2 server', async (t) => {
  const rawText = await readFile(CORS_CONFIG_PATH, 'utf8');
  const rules = validateR2CorsConfig(JSON.parse(rawText));
  const server = await startRangeAndR2Server({
    allowedOrigins: rules[0].AllowedOrigins,
    allowLoopbackOrigins: false,
  });
  t.after(() => server.close());

  const pdf = createSyntheticPdf(2);
  const key = 'papers/upsc-nda/2026-nda-1-maths-question-paper.pdf';
  server.seedObject(key, pdf);

  for (const origin of rules[0].AllowedOrigins) {
    const preflight = await fetch(`${server.baseUrl}/${key}`, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'Range',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
    assert.equal(
      preflight.headers.get('access-control-allow-methods'),
      'GET, HEAD',
    );
    assert.equal(
      preflight.headers.get('access-control-allow-headers'),
      'Range, Content-Type',
    );
    assert.equal(
      preflight.headers.get('access-control-expose-headers'),
      'Content-Length, Content-Range, Accept-Ranges, ETag',
    );
  }

  const blockedOriginPreflight = await fetch(`${server.baseUrl}/${key}`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://evil.example',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'Range',
    },
  });
  assert.equal(blockedOriginPreflight.status, 403);
  assert.equal(
    blockedOriginPreflight.headers.get('access-control-allow-origin'),
    null,
  );

  const disallowedMethodPreflight = await fetch(`${server.baseUrl}/${key}`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://hodivo.app',
      'Access-Control-Request-Method': 'PUT',
    },
  });
  assert.equal(disallowedMethodPreflight.status, 403);
  assert.equal(
    disallowedMethodPreflight.headers.get('access-control-allow-origin'),
    null,
  );

  const rangeRes = await fetch(`${server.baseUrl}/${key}`, {
    method: 'GET',
    headers: {
      Origin: 'https://hodivo.app',
      Range: 'bytes=0-31',
    },
  });
  assert.equal(rangeRes.status, 206);
  assert.equal(
    rangeRes.headers.get('access-control-allow-origin'),
    'https://hodivo.app',
  );
  assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
  assert.ok(rangeRes.headers.get('content-range')?.startsWith('bytes 0-31/'));
  assert.ok(rangeRes.headers.get('etag'));
  const slice = Buffer.from(await rangeRes.arrayBuffer());
  assert.deepEqual(slice, pdf.subarray(0, 32));
});

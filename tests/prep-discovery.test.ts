import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatRobotsTxt } from '../app/robots.js';
import { collectPrepPaths } from '../lib/prep/sitemap.js';
import { SEO_ROUTE_REGISTRY } from '../lib/seo-registry.js';

const answer = (body: unknown, ok = true) =>
  (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

test('only published courses reach the sitemap, without the preview token', async () => {
  let sent: RequestInit | undefined;
  const paths = await collectPrepPaths('http://api', (async (
    _url: string,
    init: RequestInit,
  ) => {
    sent = init;
    return {
      ok: true,
      json: async () => ({
        courses: [
          { family: 'gate', exam: null, branch: 'electrical' },
          { family: 'ssc', exam: 'cgl', branch: null },
          { family: '../bad', exam: null, branch: null },
        ],
      }),
    };
  }) as unknown as typeof fetch);
  assert.deepEqual(paths, [
    '/prepare/government',
    '/prepare/government/gate/electrical',
    '/prepare/government/ssc/cgl',
  ]);
  assert.equal(sent?.headers, undefined);
});

test('no published course, or a failed API, adds nothing', async () => {
  assert.deepEqual(await collectPrepPaths('x', answer({ courses: [] })), []);
  await assert.rejects(collectPrepPaths('x', answer({}, false)));
  await assert.rejects(collectPrepPaths('x', answer({})));
  const down = (async () => {
    throw new Error('down');
  }) as unknown as typeof fetch;
  await assert.rejects(collectPrepPaths('x', down));
});

test('search engines and assistants are told about both preparations', () => {
  const patterns = SEO_ROUTE_REGISTRY.map((entry) => entry.pattern);
  assert.ok(patterns.includes('/prepare/government'));
  assert.ok(patterns.includes('/prepare/government/[...path]'));
  assert.match(formatRobotsTxt('https://hodivo.app'), /\/prepare\/government/);
  for (const file of ['public/llms.txt', 'lib/markdown-negotiation.ts']) {
    const text = readFileSync(file, 'utf8');
    assert.match(text, /\/prepare\/government/);
    assert.match(text, /\/corporate\/prepare/);
    assert.match(text, /progress/i);
  }
});

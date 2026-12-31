import { emptyCatalogues } from './e2e/helpers/sitemap-fixtures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SEO_ROUTE_REGISTRY, isPublicIndexablePath } from '../lib/seo-registry';
import { formatRobotsTxt } from '../app/robots';
import { buildSitemapEntries, generateSitemap } from '../app/sitemap';
import {
  INDEXNOW_ENDPOINT,
  normalizeIndexNowUrls,
  submitIndexNowUrls,
} from '../src/lib/indexnow';
import {
  parseExamUpdateRevalidationQuery,
  parseMockTestRevalidationQuery,
} from '../src/lib/notify-jobs-revalidation';

test('SEO_ROUTE_REGISTRY covers public educational routes and excludes private routes', () => {
  const byPattern = new Map(
    SEO_ROUTE_REGISTRY.map((entry) => [entry.pattern, entry]),
  );

  for (const publicPattern of [
    '/',
    '/jobs',
    '/exam-updates',
    '/papers',
    '/mock-tests',
    '/mock-tests/[examKey]',
    '/typing',
    '/tools/prepare-file',
    '/advertise',
    '/corporate/jobs',
    '/corporate/jobs/[slug]',
    '/corporate/prepare',
    '/corporate/prepare/[slug]',
  ]) {
    const policy = byPattern.get(publicPattern);
    assert.ok(policy, `Missing SEO policy for ${publicPattern}`);
    assert.equal(policy.indexable, true, `${publicPattern} must be indexable`);
    assert.equal(policy.inSitemap, true, `${publicPattern} must be in sitemap`);
  }

  const setPolicy = byPattern.get('/mock-tests/[examKey]/[setSlug]');
  assert.equal(setPolicy?.indexable, false);
  assert.equal(setPolicy?.inSitemap, false);
  assert.equal(setPolicy?.indexNowEligible, false);

  // Listed for search engines since it was added to the sitemap.
  const board = byPattern.get('/typing/leaderboard');
  assert.equal(board?.indexable, true);
  assert.equal(board?.inSitemap, true);

  for (const privatePattern of [
    '/profile',
    '/saved',
    '/results',
    '/admin/review',
    '/mock-tests/timed-demo',
    '/typing/progress',
    '/advertise/new',
    '/advertise/my-ads',
    '/corporate/saved',
  ]) {
    const policy = byPattern.get(privatePattern);
    assert.ok(policy, `Missing SEO policy for ${privatePattern}`);
    assert.equal(policy.indexable, false, `${privatePattern} must be noindex`);
    assert.equal(
      policy.inSitemap,
      false,
      `${privatePattern} must not be in sitemap`,
    );
    assert.equal(
      policy.indexNowEligible,
      false,
      `${privatePattern} must not be IndexNow eligible`,
    );
  }

  const googleApiEligible = SEO_ROUTE_REGISTRY.filter(
    (entry) => entry.googleIndexingApiEligible,
  ).map((entry) => entry.pattern);
  assert.deepEqual(googleApiEligible, ['/jobs/[id]']);
});

test('the sitemap lists the public advertiser guide and excludes account routes', () => {
  const urls = buildSitemapEntries([], { origin: 'https://hodivo.app' }).map(
    ({ url }) => url,
  );
  assert.ok(urls.includes('https://hodivo.app/advertise'));
  assert.ok(!urls.includes('https://hodivo.app/advertise/new'));
  assert.ok(!urls.includes('https://hodivo.app/advertise/my-ads'));
  assert.equal(isPublicIndexablePath('/advertise'), true);
  assert.equal(isPublicIndexablePath('/advertise/new'), false);
  assert.equal(isPublicIndexablePath('/advertise/my-ads'), false);
});

test('isPublicIndexablePath allows public mock-test landings and blocks private/deep-session paths', () => {
  assert.equal(isPublicIndexablePath('/mock-tests'), true);
  assert.equal(isPublicIndexablePath('/mock-tests/ssc-cgl'), true);
  assert.equal(
    isPublicIndexablePath('/mock-tests/ssc-cgl/2024-tier-2-paper-1'),
    true,
  );
  assert.equal(isPublicIndexablePath('/papers/ssc-cgl/2024-tier-2'), true);
  assert.equal(isPublicIndexablePath('/exam-updates/ssc-cgl-result'), true);

  assert.equal(
    isPublicIndexablePath(
      '/mock-tests/ssc-cgl/2024-tier-2-paper-1/attempt-123',
    ),
    false,
  );
  assert.equal(isPublicIndexablePath('/mock-tests/timed-demo'), false);
  assert.equal(isPublicIndexablePath('/admin/review'), false);
  assert.equal(isPublicIndexablePath('/api/mock-tests'), false);
  assert.equal(isPublicIndexablePath('/profile'), false);
  assert.equal(isPublicIndexablePath('/typing/progress'), false);
  assert.equal(isPublicIndexablePath('/corporate/jobs'), true);
  assert.equal(isPublicIndexablePath('/corporate/saved'), false);
});

test('robots.txt allows public educational sections and disallows private/demo routes', () => {
  const txt = formatRobotsTxt('https://hodivo.app');
  assert.match(txt, /Allow: \/mock-tests/);
  assert.match(txt, /Allow: \/corporate\/jobs/);
  assert.match(txt, /Allow: \/corporate\/prepare/);
  assert.match(txt, /Disallow: \/corporate\/saved/);
  assert.match(txt, /Allow: \/papers/);
  assert.match(txt, /Allow: \/exam-updates/);
  assert.match(txt, /Disallow: \/admin\//);
  assert.match(txt, /Disallow: \/mock-tests\/timed-demo/);
  assert.match(txt, /Disallow: \/typing\/progress/);
  assert.match(txt, /Sitemap: https:\/\/hodivo\.app\/sitemap\.xml/);
});

test('buildSitemapEntries includes /mock-tests, exam hubs, and individual mock-test sets', () => {
  const entries = buildSitemapEntries([], {
    origin: 'https://hodivo.app',
    mockTestExamKeys: ['ssc-cgl', 'upsc-epfo', 'invalid/key'],
    mockTestSetPaths: [
      '/mock-tests/ssc-cgl/2022-tier-2-paper-1-2023-03-02',
      '/mock-tests/upsc-epfo/2023-eo-ao',
    ],
  });
  const urls = entries.map((e) => e.url);
  assert.ok(urls.includes('https://hodivo.app/mock-tests'));
  assert.ok(urls.includes('https://hodivo.app/mock-tests/ssc-cgl'));
  assert.ok(urls.includes('https://hodivo.app/mock-tests/upsc-epfo'));
  assert.ok(
    urls.includes(
      'https://hodivo.app/mock-tests/ssc-cgl/2022-tier-2-paper-1-2023-03-02',
    ),
  );
  assert.ok(
    urls.includes('https://hodivo.app/mock-tests/upsc-epfo/2023-eo-ao'),
  );
  assert.ok(!urls.some((u) => u.includes('invalid/key')));
});

test('parseExamUpdateRevalidationQuery and parseMockTestRevalidationQuery include detail and sitemap paths', () => {
  assert.deepEqual(
    parseExamUpdateRevalidationQuery(
      new URLSearchParams('scope=exam-updates&slug=ssc-cgl-2025-result'),
    ),
    ['/exam-updates', '/exam-updates/ssc-cgl-2025-result', '/sitemap.xml'],
  );
  assert.deepEqual(
    parseMockTestRevalidationQuery(
      new URLSearchParams(
        'scope=mock-tests&examKey=ssc-cgl&setSlug=2022-tier-2-paper-1-2023-03-02',
      ),
    ),
    [
      '/mock-tests',
      '/mock-tests/ssc-cgl',
      '/mock-tests/ssc-cgl/2022-tier-2-paper-1-2023-03-02',
      '/sitemap.xml',
    ],
  );
  assert.equal(
    parseExamUpdateRevalidationQuery(
      new URLSearchParams('scope=exam-updates&slug=../bad'),
    ),
    null,
  );
});

test('normalizeIndexNowUrls enforces canonical host allowlist and filters private URLs', () => {
  const { accepted, rejected } = normalizeIndexNowUrls([
    '/mock-tests',
    'https://hodivo.app/mock-tests/ssc-cgl',
    'https://hodivo.app/mock-tests/ssc-cgl#section',
    'https://hodivo.app/mock-tests/ssc-cgl/2024-tier-2-paper-1',
    'https://hodivo.app/mock-tests/ssc-cgl/2024-tier-2-paper-1/attempt-1',
    'https://hodivo.app/admin/review',
    'http://hodivo.app/jobs',
    'https://evil.example/jobs',
    'http://localhost:3000/jobs',
  ]);

  assert.deepEqual(accepted, [
    'https://hodivo.app/mock-tests',
    'https://hodivo.app/mock-tests/ssc-cgl',
  ]);
  assert.equal(rejected.length, 6);
});

test('submitIndexNowUrls sends valid payload and retries on 429', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  let attempt = 0;

  const result = await submitIndexNowUrls(
    ['/mock-tests', '/mock-tests/ssc-cgl'],
    {
      env: {
        NODE_ENV: 'production',
        INDEXNOW_ENABLED: 'true',
        INDEXNOW_KEY: 'hodivo-indexnow-test-key-1234',
        SITE_URL: 'https://hodivo.app',
      },
      sleepImpl: async () => {},
      fetchImpl: (async (input, init) => {
        attempt += 1;
        calls.push({
          url: String(input),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        if (attempt === 1) {
          return new Response('rate limited', {
            status: 429,
            headers: { 'retry-after': '1' },
          });
        }
        return new Response('', { status: 202 });
      }) as typeof fetch,
    },
  );

  assert.equal(result.status, 'accepted');
  assert.equal(result.submittedCount, 2);
  assert.equal(result.httpStatus, 202);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, INDEXNOW_ENDPOINT);
  assert.equal(calls[0].body.host, 'hodivo.app');
  assert.equal(
    calls[0].body.keyLocation,
    'https://hodivo.app/indexnow-key.txt',
  );
  assert.deepEqual(calls[0].body.urlList, [
    'https://hodivo.app/mock-tests',
    'https://hodivo.app/mock-tests/ssc-cgl',
  ]);
});

import fs from 'node:fs';
import path from 'node:path';
import { evaluateMockTestSetEligibility } from '../lib/seo-registry';
import { mockTestSetSyncEvent } from '../src/lib/sync-queue';

test('evaluateMockTestSetEligibility keeps every sign-in set page out of search', () => {
  for (const [kind, questionCount] of [
    ['paper', 100],
    ['section', 40],
    ['topic', 8],
    ['paper', 0],
  ] as const) {
    const result = evaluateMockTestSetEligibility({ kind, questionCount });
    assert.equal(result.indexable, false);
    assert.equal(result.inSitemap, false);
    assert.deepEqual(result.robots, { index: false, follow: true });
  }
});

test('submitIndexNowUrls skips non-production environments and retries 503 up to bounded attempts', async () => {
  const previewResult = await submitIndexNowUrls(['/mock-tests'], {
    env: {
      NODE_ENV: 'development',
      INDEXNOW_ENABLED: 'true',
      INDEXNOW_KEY: 'hodivo-indexnow-test-key-1234',
    },
  });
  assert.equal(previewResult.status, 'skipped');

  let attempts = 0;
  const failed503 = await submitIndexNowUrls(['/mock-tests/ssc-cgl'], {
    env: {
      NODE_ENV: 'production',
      INDEXNOW_ENABLED: 'true',
      INDEXNOW_KEY: 'hodivo-indexnow-test-key-1234',
      SITE_URL: 'https://hodivo.app',
    },
    sleepImpl: async () => {},
    fetchImpl: (async () => {
      attempts += 1;
      return new Response('unavailable', { status: 503 });
    }) as typeof fetch,
  });
  assert.equal(failed503.status, 'failed');
  assert.equal(failed503.httpStatus, 503);
  assert.equal(attempts, 3);
});

test('mockTestSetSyncEvent creates durable MOCK_TEST_SET sync event and app.ts routes mock-test reads to prismaRead', () => {
  assert.deepEqual(mockTestSetSyncEvent('set-123'), {
    entityType: 'MOCK_TEST_SET',
    entityId: 'set-123',
  });

  const appSource = fs.readFileSync(
    path.join(process.cwd(), 'src/app.ts'),
    'utf8',
  );
  assert.match(
    appSource,
    /registerMockTestRoutes\(\s*app,\s*appAuth,\s*undefined,\s*database\s*\?\?\s*prismaRead\s*\)/,
  );
});

test('generateSitemap reads sourcePapers, sections, and topics from /api/mock-tests/[examKey]', async () => {
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/api/jobs?')) {
      return new Response(
        JSON.stringify({
          data: [],
          pagination: { totalPages: 1, totalItems: 0 },
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/mock-tests')) {
      return new Response(
        JSON.stringify({
          exams: [{ examKey: 'ssc-cgl', questionCount: 150 }],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/mock-tests/ssc-cgl')) {
      return new Response(
        JSON.stringify({
          sourcePapers: [
            { setSlug: '2022-tier-2-paper-1-2023-03-02', questionCount: 141 },
          ],
          sections: [
            { setSlug: 'section-quantitative-aptitude', questionCount: 40 },
          ],
          topics: [
            {
              setSlug: 'topic-quantitative-aptitude--percentage',
              questionCount: 8,
            },
            { setSlug: 'topic-quantitative-aptitude--tiny', questionCount: 2 },
          ],
        }),
        { status: 200 },
      );
    }
    const empty = emptyCatalogues.get(new URL(url).pathname);
    if (empty) return Response.json(empty);
    return new Response(JSON.stringify({}), { status: 404 });
  }) as typeof fetch;

  const entries = await generateSitemap({
    origin: 'https://hodivo.app',
    backendUrl: 'http://backend.internal',
    fetchImpl,
  });
  const urls = entries.map((e) => e.url);
  assert.ok(urls.includes('https://hodivo.app/mock-tests/ssc-cgl'));
  assert.deepEqual(
    urls.filter((url) => url.includes('/mock-tests/ssc-cgl/')),
    [],
  );
});

test('sign-in mock test set pages are never submitted to IndexNow', () => {
  const { accepted } = normalizeIndexNowUrls([
    '/mock-tests',
    '/mock-tests/ssc-cgl',
    '/mock-tests/ssc-cgl/2022-tier-2-paper-1-2023-03-02',
  ]);
  assert.deepEqual(accepted, [
    'https://hodivo.app/mock-tests',
    'https://hodivo.app/mock-tests/ssc-cgl',
  ]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateSitemap } from '../app/sitemap';
import { JOB_HUBS, hubPath } from '../components/jobs/job-hubs';
import { emptyCatalogues } from './e2e/helpers/sitemap-fixtures.js';

const paperDate = '2026-04-02T00:00:00.000Z';
const resultDate = '2026-04-03T00:00:00.000Z';
const jobDate = '2026-04-04T00:00:00.000Z';
const result = {
  id: 'result',
  slug: 'result',
  title: 'Result',
  kind: 'RESULT',
  summary: 'Result',
  officialNoticeUrl: 'https://example.org',
  recruitment: { title: 'Exam', cycleLabel: '2026' },
  publishedAt: resultDate,
  updatedAt: '2030-01-01T00:00:00.000Z',
};
const sources = {
  '/api/jobs': {
    data: [{ id: 'one', postName: 'Clerk', applicationLastDate: '2099-01-01' }],
    pagination: { totalItems: 1 },
  },
  '/api/papers': { hubs: [{ examKey: 'ssc', paperCount: 2 }] },
  '/api/papers/ssc': {
    papers: [
      { examKey: 'ssc', slug: 'one', updatedAt: paperDate },
      { examKey: 'ssc', slug: 'two', updatedAt: 'bad' },
    ],
  },
  '/api/mock-tests': { exams: [{ examKey: 'ssc' }] },
  '/api/mock-tests/ssc': {
    sourcePapers: [{ setSlug: 'paper' }],
    sections: [{ setSlug: 'section', questionCount: 5 }],
    topics: [{ setSlug: 'topic', questionCount: 5 }],
  },
  '/api/exam-updates': { items: [result], nextCursor: 'second' },
  '/api/exam-updates?cursor=second': {
    items: [{ ...result, slug: 'second', publishedAt: null }],
    nextCursor: null,
  },
  '/api/corporate/jobs?page=1': {
    data: [
      {
        places: [
          { slug: 'one', publishedAt: jobDate },
          { slug: 'two', publishedAt: paperDate },
          { slug: 'private', indexable: false },
        ],
        publishedAt: resultDate,
      },
    ],
    pagination: { totalPages: 2 },
  },
  '/api/corporate/jobs?page=2': {
    data: [{ places: [{ slug: 'three' }] }],
    pagination: { totalPages: 2 },
  },
  '/api/corporate/roles': { roles: [{ slug: 'developer' }] },
  '/api/prep/government': {
    courses: [{ family: 'ssc', exam: 'cgl', branch: null }],
  },
};

function generate(overrides: Record<string, unknown> = {}) {
  const responses: Record<string, unknown> = { ...sources, ...overrides };
  return generateSitemap({
    backendUrl: 'http://localhost:8081',
    fetchImpl: async (input) => {
      const { pathname, searchParams } = new URL(String(input));
      const cursor = searchParams.get('cursor');
      const key =
        pathname +
        (pathname === '/api/corporate/jobs'
          ? '?page=' + searchParams.get('page')
          : cursor
            ? '?cursor=' + cursor
            : '');
      const body = responses[key];
      if (body instanceof Error) throw body;
      return body instanceof Response ? body : Response.json(body);
    },
  });
}

for (const path of Object.keys(sources).slice(1)) {
  test(`sitemap rejects failures from ${path}`, async () => {
    for (const failure of [
      new Response(null, { status: 503 }),
      new TypeError('offline'),
      new DOMException('expired', 'TimeoutError'),
      {},
      new Response('{'),
    ]) {
      await assert.rejects(generate({ [path]: failure }));
    }
  });
}

test('sitemap rejects unusable pagination and malformed set lists', async () => {
  for (const overrides of [
    { '/api/mock-tests/ssc': { sourcePapers: [], sections: {}, topics: [] } },
    { '/api/exam-updates?cursor=second': { items: [], nextCursor: 42 } },
    {
      '/api/exam-updates?cursor=second': {
        items: [result],
        nextCursor: 'second',
      },
    },
    {
      '/api/corporate/jobs?page=1': {
        data: [{ places: [] }],
        pagination: { totalPages: 'two' },
      },
    },
  ])
    await assert.rejects(generate(overrides));
});

for (const [path, field, invalid] of [
  ['/api/jobs', 'data', {}],
  ['/api/papers', 'hubs', { examKey: 'bad', paperCount: -1 }],
  ['/api/papers/ssc', 'papers', { examKey: 'ssc', slug: '../bad' }],
  ['/api/mock-tests', 'exams', { examKey: 42 }],
  [
    '/api/mock-tests/ssc',
    'sourcePapers',
    { setSlug: 'bad', questionCount: 'many' },
  ],
  ['/api/mock-tests/ssc', 'sections', { setSlug: 42, questionCount: 5 }],
  ['/api/mock-tests/ssc', 'topics', { setSlug: '../bad', questionCount: 5 }],
  ['/api/exam-updates', 'items', { slug: 'incomplete' }],
  ['/api/exam-updates?cursor=second', 'items', { ...result, slug: '../bad' }],
  ['/api/corporate/jobs?page=1', 'data', { places: {} }],
  ['/api/corporate/roles', 'roles', { slug: '../bad' }],
] as const) {
  test(`sitemap skips invalid ${field} in ${path}`, async () => {
    const body: Record<string, unknown> = sources[path];
    const siblings = body[field];
    assert.ok(Array.isArray(siblings));
    const mixed = { ...body, [field]: [null, {}, invalid, ...siblings] };
    assert.deepEqual(await generate({ [path]: mixed }), await generate());
  });
}

test('corporate jobs skip bad places on valid cards', async () => {
  const path = '/api/corporate/jobs?page=1';
  const page = sources[path];
  const [card] = page.data;
  const places = [
    null,
    {},
    { slug: '../bad' },
    { slug: 'bad', indexable: 'false' },
    ...card.places,
  ];
  assert.deepEqual(
    await generate({ [path]: { ...page, data: [{ ...card, places }] } }),
    await generate(),
  );
});

test('corporate pagination tolerates page drift and caps large catalogues', async () => {
  await generate({
    '/api/corporate/jobs?page=2': {
      data: [],
      pagination: { page: 1, totalPages: 1 },
    },
  });
  const entries = await generate(
    Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => [
        '/api/corporate/jobs?page=' + (i + 1),
        {
          data: [{ places: [{ slug: 'city-' + (i + 1) }] }],
          pagination: { totalPages: 501 },
        },
      ]),
    ),
  );
  assert.equal(
    entries.filter((entry) => entry.url.includes('/corporate/jobs/')).length,
    500,
  );
});

test('sitemap accepts empty catalogues', async () => {
  await generate({
    ...Object.fromEntries(emptyCatalogues),
    '/api/corporate/jobs?page=1': emptyCatalogues.get('/api/corporate/jobs'),
  });
  await generate({
    '/api/papers/ssc': { papers: [] },
    '/api/mock-tests/ssc': { paperSets: [], sectionSets: [], topicSets: [] },
  });
});

test('sitemap dates come only from paper, result and corporate detail records', async () => {
  const entries = await generate();
  const paths = entries.map((entry) => new URL(entry.url).pathname);
  assert.ok(paths.includes('/mock-tests/ssc'));
  assert.ok(paths.includes('/corporate/jobs/three'));
  assert.ok(paths.includes('/corporate/prepare/developer'));
  assert.ok(paths.includes('/exam-updates/second'));
  assert.ok(paths.includes('/papers/ssc/one'));
  assert.ok(!paths.includes('/papers/ssc/two'));
  assert.ok(!paths.includes('/corporate/jobs/private'));
  assert.deepEqual(
    entries
      .filter((entry) => entry.lastModified !== undefined)
      .map((entry) => [new URL(entry.url).pathname, entry.lastModified]),
    [
      ['/papers/ssc/one', paperDate],
      ['/exam-updates/result', resultDate],
      ['/corporate/jobs/one', jobDate],
      ['/corporate/jobs/two', paperDate],
    ],
  );
});

test('job sitemap entries use lastUpdatedAt and omit invalid or missing dates', async () => {
  const jobDate = '2026-05-01T00:00:00.000Z';
  const entries = await generate({
    '/api/jobs': {
      data: [
        {
          id: 'with-update',
          postName: 'Reviewed Job',
          applicationLastDate: '2099-01-01',
          lastUpdatedAt: jobDate,
        },
        {
          id: 'without-update',
          postName: 'Missing Date Job',
          applicationLastDate: '2099-01-01',
          lastUpdatedAt: null,
        },
        {
          id: 'invalid-update',
          postName: 'Invalid Date Job',
          applicationLastDate: '2099-01-01',
          lastUpdatedAt: 'not-a-date',
        },
      ],
      pagination: { totalItems: 3 },
    },
  });
  const byPath = new Map(
    entries.map((entry) => [new URL(entry.url).pathname, entry]),
  );
  assert.equal(byPath.get('/jobs/with-update')?.lastModified, jobDate);
  assert.equal(
    'lastModified' in (byPath.get('/jobs/without-update') ?? {}),
    false,
  );
  assert.equal(
    'lastModified' in (byPath.get('/jobs/invalid-update') ?? {}),
    false,
  );
  assert.equal('lastModified' in (byPath.get('/jobs/closed') ?? {}), false);
  const hubPaths = new Set(JOB_HUBS.map((hub) => hubPath(hub.slug)));
  const hubEntries = entries.filter((entry) =>
    hubPaths.has(new URL(entry.url).pathname),
  );
  assert.ok(hubEntries.length > 0);
  for (const entry of hubEntries) {
    assert.equal('lastModified' in entry, false);
  }
});

test('null optional fields keep their records in the sitemap', async () => {
  const entries = await generate({
    '/api/mock-tests': { exams: [{ examKey: 'ssc', questionCount: null }] },
    '/api/mock-tests/ssc': {
      sourcePapers: [{ setSlug: 'paper', questionCount: null }],
      sections: [],
      topics: [],
    },
    '/api/corporate/jobs?page=1': {
      data: [{ places: [{ slug: 'one', indexable: null }] }],
      pagination: { totalPages: 1 },
    },
  });
  const paths = entries.map((entry) => new URL(entry.url).pathname);
  assert.ok(paths.includes('/mock-tests/ssc'));
  assert.ok(paths.includes('/corporate/jobs/one'));
});

// Removed between the list read and the detail read: gone, not an outage.
test('sitemap skips an exam whose detail list answers 404', async () => {
  for (const path of ['/api/papers/ssc', '/api/mock-tests/ssc']) {
    const entries = await generate({
      [path]: new Response(null, { status: 404 }),
    });
    assert.ok(entries.length > 0);
  }
});

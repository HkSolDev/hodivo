import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { examUpdateRedirects } from '../src/lib/exam-update-redirects.js';
import { buildApp } from '../src/app.js';
import { SYNC_STREAM_KEY } from '../src/lib/sync-queue.js';
import { applySyncEvent, parseStreamEvent } from '../src/worker/sync-worker.js';
import { RedisStreamTestServer } from './helpers/redis-stream-test-server.js';
import { authDatabase } from './helpers/auth-database.js';

const token = 'fictional-exam-updates-import-token';
const importUrl = '/api/admin/import-exam-updates';

const admitCard = {
  recruitment: {
    identityKey: 'ssc:example-2025',
    issuerKey: 'ssc',
    title: 'Example Graduate Examination',
    cycleLabel: '2025',
    advertisementNumber: 'EXAMPLE/2025',
  },
  slug: 'example-2025-admit-card',
  sourceItemKey: 'notice-2026-01:admit-card',
  kind: 'ADMIT_CARD',
  scope: 'RECRUITMENT_WIDE',
  title: 'Example Graduate Examination admit card',
  summary: 'The admit card is expected before the exam.',
  officialNoticeUrl: 'https://ssc.gov.in/notices/example',
  officialPublishedAt: new Date(Date.now() - 86_400_000).toISOString(),
  verifiedAt: new Date().toISOString(),
  publicationStatus: 'PUBLISHED',
  details: {
    availability: 'EXPECTED',
    portalUrl: 'https://ssc.gov.in/example-login',
  },
};

test('exam-update import requires the ingestion credential', async (t) => {
  const app = buildApp(undefined, {
    AUTH_ENABLED: 'false',
    INGEST_TOKEN: token,
  });
  t.after(() => app.close());
  const response = await app.inject({
    method: 'POST',
    url: importUrl,
    headers: { 'idempotency-key': 'exam-updates-unauthenticated' },
    payload: { updates: [admitCard] },
  });
  assert.equal(response.statusCode, 401);
});

test('exam-update import rejects a payload for a different kind before writing', async (t) => {
  const app = buildApp(undefined, {
    AUTH_ENABLED: 'false',
    INGEST_TOKEN: token,
  });
  t.after(() => app.close());
  const response = await app.inject({
    method: 'POST',
    url: importUrl,
    headers: {
      authorization: `Bearer ${token}`,
      'idempotency-key': 'exam-updates-invalid-kind',
    },
    payload: {
      updates: [
        { ...admitCard, details: { listType: 'SHORTLIST', lists: [] } },
      ],
    },
  });
  assert.equal(response.statusCode, 400);
});

test('public exam-updates list exposes stage, officialPublishedAt and publishedAt', async (t) => {
  const sampleRow = {
    id: 'upd-res-1',
    slug: 'dsssb-post-code-06-24-final-result',
    kind: 'RESULT',
    scope: 'POST_SCOPED',
    stage: 'TIER_1',
    title: 'DSSSB Tier I Result (Post Code 06/24)',
    seoTitle: 'DSSSB Tier I Result 2026 (Post Code 06/24)',
    details: { nextStage: 'Tier II' },
    summary: 'Official result notice.',
    officialNoticeUrl: 'https://dsssb.delhi.gov.in/example-result.pdf',
    officialPublishedAt: '2026-11-10T00:00:00.000Z',
    verifiedAt: '2026-11-11T00:00:00.000Z',
    status: 'PUBLISHED',
    publishedAt: '2026-11-12T00:00:00.000Z',
    recruitment: {
      id: 'rec-1',
      identityKey: 'dsssb:2024',
      issuerKey: 'dsssb',
      title: 'DSSSB Recruitment',
      cycleLabel: '2024',
      advertisementNumber: '06/24',
      officialNotificationUrl: 'https://dsssb.delhi.gov.in/advt-06-24.pdf',
    },
  };
  let capturedSelect: Record<string, unknown> | undefined;
  let capturedWhere: Record<string, unknown> | undefined;
  const fakeReadDb = {
    recruitmentUpdate: {
      findMany: async (args: {
        select?: Record<string, unknown>;
        where?: Record<string, unknown>;
      }) => {
        capturedSelect = args.select;
        capturedWhere = args.where;
        return [sampleRow];
      },
    },
  } as unknown as Parameters<typeof buildApp>[2];
  const app = buildApp(
    undefined,
    { AUTH_ENABLED: 'false', INGEST_TOKEN: token },
    fakeReadDb,
  );
  t.after(() => app.close());

  const response = await app.inject({
    method: 'GET',
    url: '/api/exam-updates?kind=RESULTS',
  });
  assert.equal(response.statusCode, 200);
  const expiry = capturedWhere?.AND as
    { OR: [{ officialPublishedAt: { gt: Date } }, unknown] } | undefined;
  assert.ok(
    expiry,
    'The database query must exclude expired notices before pagination',
  );
  const cutoff = expiry.OR[0].officialPublishedAt.gt;
  assert.ok(Math.abs(Date.now() - cutoff.getTime() - 30 * 86_400_000) < 10_000);
  assert.deepEqual(expiry.OR[1], {
    officialPublishedAt: null,
    publishedAt: { gt: cutoff },
  });
  assert.equal(capturedSelect?.stage, true);
  assert.equal(capturedSelect?.seoTitle, true);
  assert.equal(capturedSelect?.officialPublishedAt, true);
  assert.equal(capturedSelect?.publishedAt, true);
  const body = response.json() as {
    items: Array<Record<string, unknown>>;
    nextCursor: string | null;
  };
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].stage, 'TIER_1');
  assert.equal(
    body.items[0].seoTitle,
    'DSSSB Tier I Result 2026 (Post Code 06/24)',
  );
  assert.equal(body.items[0].nextStage, 'Tier II');
  assert.equal(Object.hasOwn(body.items[0], 'details'), false);
  assert.equal(body.items[0].officialPublishedAt, '2026-11-10T00:00:00.000Z');
  assert.equal(body.items[0].publishedAt, '2026-11-12T00:00:00.000Z');
  assert.equal(body.nextCursor, null);
});

test('public exam-update detail exposes published same-recruitment relatedUpdates', async (t) => {
  const detailRow = {
    id: 'upd-res-1',
    slug: 'kvs-select-panel-2025',
    recruitmentId: 'rec-kvs-2025',
    kind: 'RESULT',
    scope: 'RECRUITMENT_WIDE',
    stage: 'FINAL_RESULT',
    title: 'KVS PGT Select Panel 2025',
    summary: 'Official select panel released.',
    officialNoticeUrl: 'https://kvsangathan.nic.in/panel.pdf',
    officialPublishedAt: '2026-11-14T00:00:00.000Z',
    verifiedAt: '2026-11-14T12:00:00.000Z',
    status: 'PUBLISHED',
    publishedAt: '2026-11-16T00:00:00.000Z',
    details: { lists: [] },
    recruitment: {
      id: 'rec-kvs-2025',
      identityKey: 'kvs:2025',
      issuerKey: 'kvs',
      title: 'KVS Recruitment',
      cycleLabel: '2025',
      advertisementNumber: 'KVS/2025',
      officialNotificationUrl: 'https://kvsangathan.nic.in/advt.pdf',
    },
  };
  const followUpRow = {
    id: 'upd-dv-2',
    slug: 'kvs-dv-schedule-2025',
    kind: 'ADMIT_CARD',
    scope: 'RECRUITMENT_WIDE',
    stage: 'DOCUMENT_VERIFICATION',
    title: 'KVS Document Verification Call Letter 2025',
    summary: 'Download DV call letter.',
    officialNoticeUrl: 'https://kvsangathan.nic.in/dv.pdf',
    officialPublishedAt: '2026-11-18T00:00:00.000Z',
    verifiedAt: '2026-11-18T02:00:00.000Z',
    status: 'PUBLISHED',
    publishedAt: '2026-11-18T03:00:00.000Z',
    recruitment: detailRow.recruitment,
  };
  let capturedWhere: Record<string, unknown> | undefined;
  const fakeReadDb = {
    recruitmentUpdate: {
      findFirst: async (args: { where?: Record<string, unknown> }) =>
        args.where?.slug === detailRow.slug ? detailRow : null,
      findMany: async (args: { where?: Record<string, unknown> }) => {
        capturedWhere = args.where;
        return [followUpRow];
      },
    },
    post: {
      findMany: async () => [],
    },
  } as unknown as Parameters<typeof buildApp>[2];
  const app = buildApp(
    undefined,
    { AUTH_ENABLED: 'false', INGEST_TOKEN: token },
    fakeReadDb,
  );
  t.after(() => app.close());

  const response = await app.inject({
    method: 'GET',
    url: '/api/exam-updates/kvs-select-panel-2025',
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(capturedWhere, {
    recruitmentId: 'rec-kvs-2025',
    status: 'PUBLISHED',
    slug: { notIn: Object.keys(examUpdateRedirects) },
    id: { not: 'upd-res-1' },
    scope: 'RECRUITMENT_WIDE',
  });
  const body = response.json() as {
    relatedUpdates?: Array<{ slug: string }>;
  };
  assert.deepEqual(
    body.relatedUpdates?.map((item) => item.slug),
    ['kvs-dv-schedule-2025'],
  );
});

test('public exam-update detail scopes post-specific relatedUpdates to shared posts or recruitment-wide notices', async (t) => {
  const detailRow = {
    id: 'upd-post-1',
    slug: 'dsssb-pgt-result-2025',
    recruitmentId: 'rec-dsssb-2025',
    kind: 'RESULT',
    scope: 'POST_SCOPED',
    stage: 'FINAL_RESULT',
    title: 'DSSSB PGT Result 2025',
    summary: 'Post-specific result.',
    officialNoticeUrl: 'https://dsssb.delhi.gov.in/pgt.pdf',
    officialPublishedAt: '2026-11-14T00:00:00.000Z',
    verifiedAt: '2026-11-14T12:00:00.000Z',
    status: 'PUBLISHED',
    publishedAt: '2026-11-16T00:00:00.000Z',
    details: { lists: [] },
    recruitment: {
      id: 'rec-dsssb-2025',
      identityKey: 'dsssb:2025',
      issuerKey: 'dsssb',
      title: 'DSSSB Recruitment',
      cycleLabel: '2025',
      advertisementNumber: '06/25',
      officialNotificationUrl: 'https://dsssb.delhi.gov.in/advt.pdf',
    },
  };
  let capturedWhere: Record<string, unknown> | undefined;
  const fakeReadDb = {
    recruitmentUpdate: {
      findFirst: async (args: { where?: Record<string, unknown> }) =>
        args.where?.slug === detailRow.slug ? detailRow : null,
      findMany: async (args: { where?: Record<string, unknown> }) => {
        capturedWhere = args.where;
        return [];
      },
    },
    recruitmentUpdatePost: {
      findMany: async () => [
        {
          post: {
            id: 'post-pgt-1',
            slug: 'dsssb-pgt-2025',
            postName: 'PGT Biology',
            organization: 'DSSSB',
            publishedAt: '2026-01-01T00:00:00.000Z',
          },
        },
      ],
    },
  } as unknown as Parameters<typeof buildApp>[2];
  const app = buildApp(
    undefined,
    { AUTH_ENABLED: 'false', INGEST_TOKEN: token },
    fakeReadDb,
  );
  t.after(() => app.close());

  const response = await app.inject({
    method: 'GET',
    url: '/api/exam-updates/dsssb-pgt-result-2025',
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(capturedWhere, {
    recruitmentId: 'rec-dsssb-2025',
    status: 'PUBLISHED',
    slug: { notIn: Object.keys(examUpdateRedirects) },
    id: { not: 'upd-post-1' },
    OR: [
      { scope: 'RECRUITMENT_WIDE' },
      { posts: { some: { postId: { in: ['post-pgt-1'] } } } },
    ],
  });
});

test('public exam-update detail prioritizes a direct correction even outside the newest five notices', async (t) => {
  const detailRow = {
    id: 'upd-res-1',
    slug: 'kvs-select-panel-2025',
    recruitmentId: 'rec-kvs-2025',
    kind: 'RESULT',
    scope: 'RECRUITMENT_WIDE',
    stage: 'FINAL_RESULT',
    title: 'KVS PGT Select Panel 2025',
    summary: 'Official select panel released.',
    officialNoticeUrl: 'https://kvsangathan.nic.in/panel.pdf',
    officialPublishedAt: '2026-11-14T00:00:00.000Z',
    verifiedAt: '2026-11-14T12:00:00.000Z',
    status: 'PUBLISHED',
    publishedAt: '2026-11-16T00:00:00.000Z',
    details: { lists: [] },
    recruitment: {
      id: 'rec-kvs-2025',
      identityKey: 'kvs:2025',
      issuerKey: 'kvs',
      title: 'KVS Recruitment',
      cycleLabel: '2025',
      advertisementNumber: 'KVS/2025',
      officialNotificationUrl: 'https://kvsangathan.nic.in/advt.pdf',
    },
  };
  const correctionRow = {
    id: 'upd-corr-99',
    slug: 'kvs-select-panel-corrigendum',
    kind: 'RESULT',
    scope: 'RECRUITMENT_WIDE',
    stage: 'FINAL_RESULT',
    supersedesUpdateId: 'upd-res-1',
    title: 'KVS Select Panel Corrigendum',
    summary: 'Corrigendum.',
    officialNoticeUrl: 'https://kvsangathan.nic.in/corrigendum.pdf',
    officialPublishedAt: '2026-11-15T00:00:00.000Z',
    verifiedAt: '2026-11-15T01:00:00.000Z',
    status: 'PUBLISHED',
    publishedAt: '2026-11-15T02:00:00.000Z',
    recruitment: detailRow.recruitment,
  };
  let findFirstCalls = 0;
  const fakeReadDb = {
    recruitmentUpdate: {
      findFirst: async () => {
        findFirstCalls += 1;
        return findFirstCalls === 1 ? detailRow : correctionRow;
      },
      findMany: async () => [],
    },
    post: {
      findMany: async () => [],
    },
  } as unknown as Parameters<typeof buildApp>[2];
  const app = buildApp(
    undefined,
    { AUTH_ENABLED: 'false', INGEST_TOKEN: token },
    fakeReadDb,
  );
  t.after(() => app.close());

  const response = await app.inject({
    method: 'GET',
    url: '/api/exam-updates/kvs-select-panel-2025',
  });
  assert.equal(response.statusCode, 200);
  const body = response.json() as {
    relatedUpdates?: Array<{ slug: string }>;
  };
  assert.equal(body.relatedUpdates?.[0]?.slug, 'kvs-select-panel-corrigendum');
});

const connection = process.env.TEST_DATABASE_URL;
const publicUrl = '/api/exam-updates';
const detailUrl = `${publicUrl}/${admitCard.slug}`;

test(
  'expired notices leave the feed but stay available by link',
  { skip: !connection },
  async (t) => {
    const { app, database, publish, detail, linkPost, jobUpdates } =
      await fixture(t);
    const expired = {
      ...admitCard,
      slug: 'expired-admit-card',
      sourceItemKey: 'expired-admit-card',
      officialPublishedAt: new Date(Date.now() - 31 * 86_400_000).toISOString(),
    };
    await publish(expired, { ...admitCard, officialPublishedAt: null });
    await linkPost(admitCard.recruitment.identityKey, 'example-expiry-job');

    const response = await app.inject(publicUrl);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(
      response.json().items.map((item: { slug: string }) => item.slug),
      [admitCard.slug],
    );
    assert.equal((await detail(expired.slug)).slug, expired.slug);
    assert.deepEqual(
      (await detail()).relatedUpdates.map(
        (item: { slug: string }) => item.slug,
      ),
      [expired.slug],
    );
    assert.deepEqual(
      (await jobUpdates('example-expiry-job')).sort(),
      [admitCard.slug, expired.slug].sort(),
    );
    const allPublished = await app.inject(`${publicUrl}?includeArchived=true`);
    assert.deepEqual(
      allPublished
        .json()
        .items.map((item: { slug: string }) => item.slug)
        .sort(),
      [admitCard.slug, expired.slug].sort(),
    );
    assert.ok(
      await database.recruitmentUpdate.findUnique({
        where: { slug: expired.slug },
      }),
    );
  },
);

async function fixture(t: TestContext, env: NodeJS.ProcessEnv = {}) {
  assert.ok(connection, 'Use a disposable PostgreSQL connection');
  const { database } = await authDatabase(t, connection);
  const app = buildApp(
    undefined,
    { ...env, AUTH_ENABLED: 'false', INGEST_TOKEN: token },
    database,
    undefined,
    undefined,
    { database },
  );
  t.after(() => app.close());

  function send(...updates: unknown[]) {
    return app.inject({
      method: 'POST',
      url: importUrl,
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': randomUUID(),
      },
      payload: { updates },
    });
  }

  async function publish(...updates: unknown[]) {
    const response = await send(...updates);
    assert.equal(response.statusCode, 200, response.body);
    return response.json().items;
  }

  async function detail(slug = admitCard.slug) {
    const response = await app.inject(`${publicUrl}/${slug}`);
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  }

  async function linkPost(identityKey: string, slug: string) {
    const source = await database.source.create({
      data: { name: slug, url: `https://ssc.gov.in/notices/${slug}` },
    });
    const post = await database.post.create({
      data: {
        sourceId: source.id,
        postName: slug,
        slug,
        examKey: 'ssc-example',
      },
    });
    const linked = await app.inject({
      method: 'POST',
      url: '/api/admin/exam-updates/link-post',
      headers: { authorization: `Bearer ${token}` },
      payload: { identityKey, postId: post.id },
    });
    assert.equal(linked.statusCode, 200, linked.body);
    return post.id;
  }

  async function jobUpdates(slug: string) {
    const response = await app.inject(`/api/jobs/${slug}/exam-updates`);
    assert.equal(response.statusCode, 200, response.body);
    return response.json().items.map((item: { slug: string }) => item.slug);
  }

  return { app, database, send, publish, detail, linkPost, jobUpdates };
}

function result(slug: string, postIds: string[] = []) {
  return {
    ...admitCard,
    kind: 'RESULT',
    scope: 'POST_SCOPED',
    slug,
    sourceItemKey: `notice-2026-01:${slug}`,
    postIds,
    details: {
      listType: 'SHORTLIST',
      lists: [{ label: slug, url: `https://ssc.gov.in/results/${slug}.pdf` }],
    },
  };
}

function nextCycle() {
  return {
    ...admitCard,
    slug: 'example-2026-admit-card',
    recruitment: {
      ...admitCard.recruitment,
      identityKey: 'ssc:example-2026',
      cycleLabel: '2026',
      advertisementNumber: 'EXAMPLE/2026',
    },
  };
}

test(
  'a published update has a public detail with zero related jobs',
  { skip: !connection },
  async (t) => {
    const { publish, detail } = await fixture(t);
    await publish(admitCard);
    const update = await detail();
    assert.equal(update.slug, admitCard.slug);
    assert.deepEqual(update.relatedJobs, []);
  },
);

test(
  'an update published in 2026 stays attached to the 2025 cycle',
  { skip: !connection },
  async (t) => {
    const { publish, detail, linkPost, jobUpdates } = await fixture(t);
    const other = nextCycle();
    await publish(admitCard, other);
    await linkPost(admitCard.recruitment.identityKey, 'example-job-2025');
    await linkPost(other.recruitment.identityKey, 'example-job-2026');
    assert.equal((await detail()).recruitment.cycleLabel, '2025');
    assert.deepEqual(await jobUpdates('example-job-2025'), [admitCard.slug]);
    assert.deepEqual(await jobUpdates('example-job-2026'), [other.slug]);
  },
);

test(
  'post-scoped results require explicit links within the same recruitment',
  { skip: !connection },
  async (t) => {
    const { send, publish, linkPost, jobUpdates } = await fixture(t);
    const other = nextCycle();
    await publish(
      { ...admitCard, publicationStatus: 'DRAFT' },
      { ...other, publicationStatus: 'DRAFT' },
    );
    const first = await linkPost(
      admitCard.recruitment.identityKey,
      'example-post-a',
    );
    const second = await linkPost(
      admitCard.recruitment.identityKey,
      'example-post-b',
    );
    const unrelated = await linkPost(
      other.recruitment.identityKey,
      'example-post-other',
    );
    await publish(
      result('panel-a', [first]),
      result('panel-b', [second]),
      result('unlinked'),
    );
    assert.equal(
      (await send(result('invalid-panel', [unrelated]))).statusCode,
      400,
    );
    assert.deepEqual(await jobUpdates('example-post-a'), ['panel-a']);
    assert.deepEqual(await jobUpdates('example-post-b'), ['panel-b']);
    assert.deepEqual(await jobUpdates('example-post-other'), []);
  },
);

test(
  'replay preserves the row and slug while distinct items in one notice stay distinct',
  { skip: !connection },
  async (t) => {
    const { publish, detail, app } = await fixture(t);
    const [original, second] = await publish(admitCard, result('panel-a'));
    const [replayed] = await publish({
      ...admitCard,
      slug: 'attempted-slug-change',
      summary: 'Updated official instructions.',
    });
    assert.equal(replayed.id, original.id);
    assert.notEqual(second.id, original.id);
    assert.equal(replayed.slug, original.slug);
    assert.equal((await detail()).summary, 'Updated official instructions.');
    assert.equal(
      (await app.inject(`${publicUrl}/attempted-slug-change`)).statusCode,
      404,
    );
  },
);

test(
  'seoTitle is validated, persisted, and exposed on the public exam update',
  { skip: !connection },
  async (t) => {
    const { publish, detail, app } = await fixture(t);
    const seoTitle = 'SSC Example Admit Card 2026 Download (Official)';
    const [original] = await publish({ ...admitCard, seoTitle });
    const published = await detail();
    assert.equal(published.seoTitle, seoTitle);
    assert.equal(published.title, admitCard.title);
    await publish({ ...admitCard, seoTitle: 'SSC Example Admit Card 2026' });
    assert.equal((await detail()).seoTitle, 'SSC Example Admit Card 2026');
    assert.equal((await detail()).id, original.id);

    await publish(admitCard);
    assert.equal((await detail()).seoTitle, 'SSC Example Admit Card 2026');

    await publish({ ...admitCard, seoTitle: null });
    assert.equal((await detail()).seoTitle, null);

    for (const invalid of ['line\nbreak', 'x'.repeat(201)]) {
      const response = await app.inject({
        method: 'POST',
        url: importUrl,
        headers: {
          authorization: `Bearer ${token}`,
          'idempotency-key': randomUUID(),
        },
        payload: {
          updates: [
            {
              ...admitCard,
              slug: 'invalid-seo-title',
              sourceItemKey: 'invalid-seo-title',
              seoTitle: invalid,
            },
          ],
        },
      });
      assert.equal(response.statusCode, 400);
    }
  },
);

test(
  'city details can be available separately from an expected admit card',
  { skip: !connection },
  async (t) => {
    const { publish, detail } = await fixture(t);
    const city = {
      ...admitCard,
      slug: 'example-city-details',
      sourceItemKey: 'notice-2026-01:city-details',
      kind: 'CITY_DETAILS',
      details: { ...admitCard.details, availability: 'AVAILABLE' },
    };
    await publish(admitCard, city);
    assert.equal((await detail()).details.availability, 'EXPECTED');
    assert.equal((await detail(city.slug)).details.availability, 'AVAILABLE');
    assert.equal(
      (await detail(city.slug)).details.portalUrl,
      admitCard.details.portalUrl,
    );
  },
);

test(
  'later job linking preserves public URL and unpublished updates remain private',
  { skip: !connection },
  async (t) => {
    const { app, publish, detail, linkPost, jobUpdates } = await fixture(t);
    await publish(
      admitCard,
      { ...result('draft-panel'), publicationStatus: 'DRAFT' },
      { ...result('review-panel'), publicationStatus: 'IN_REVIEW' },
    );
    const before = await detail();
    await linkPost(admitCard.recruitment.identityKey, 'example-late-job');
    const after = await detail();
    assert.equal(after.id, before.id);
    assert.equal(after.slug, before.slug);
    assert.deepEqual(
      after.relatedJobs.map((job: { slug: string }) => job.slug),
      ['example-late-job'],
    );
    assert.deepEqual(await jobUpdates('example-late-job'), [admitCard.slug]);
    assert.equal(
      (await app.inject(`${publicUrl}/draft-panel`)).statusCode,
      404,
    );
    assert.equal(
      (await app.inject(`${publicUrl}/review-panel`)).statusCode,
      404,
    );
    const list = await app.inject(publicUrl);
    assert.equal(list.statusCode, 200);
    assert.deepEqual(
      list.json().items.map((item: { slug: string }) => item.slug),
      [admitCard.slug],
    );
  },
);

test(
  'the stream syncs standalone publication and withdrawal to the public read database',
  { skip: !connection },
  async (t) => {
    assert.ok(connection);
    const redis = new RedisStreamTestServer();
    await redis.start();
    t.after(() => redis.stop());
    const { database: master, publish } = await fixture(t, {
      SYNC_REDIS_URL: redis.url,
    });
    const { database: readCopy } = await authDatabase(t, connection);
    const publicApp = buildApp(undefined, { AUTH_ENABLED: 'false' }, readCopy);
    t.after(() => publicApp.close());

    async function applyLatestEvent(id: string) {
      const latest = redis.getStreamEntries(SYNC_STREAM_KEY).at(-1);
      assert.ok(latest);
      const event = parseStreamEvent(latest.message);
      assert.deepEqual(event, {
        entityType: 'RECRUITMENT_UPDATE',
        entityId: id,
      });
      assert.ok(event);
      await applySyncEvent(event, master, readCopy, {});
    }

    const [published] = await publish(admitCard);
    assert.equal((await publicApp.inject(detailUrl)).statusCode, 404);
    await applyLatestEvent(published.id);
    const visible = await publicApp.inject(detailUrl);
    assert.equal(visible.statusCode, 200, visible.body);
    assert.deepEqual(visible.json().relatedJobs, []);

    await publish({ ...admitCard, publicationStatus: 'DRAFT' });
    await applyLatestEvent(published.id);
    assert.equal((await publicApp.inject(detailUrl)).statusCode, 404);
  },
);

test(
  'an import without Redis leaves a durable pending update event',
  { skip: !connection },
  async (t) => {
    const { database, publish } = await fixture(t);
    const [published] = await publish(admitCard);
    const events = await database.syncOutbox.findMany({
      where: { entityId: published.id },
      select: { entityType: true, status: true },
    });
    assert.deepEqual(events, [
      { entityType: 'RECRUITMENT_UPDATE', status: 'PENDING' },
    ]);
  },
);

test(
  'correction links survive out-of-order read-copy events',
  { skip: !connection },
  async (t) => {
    assert.ok(connection);
    const { database: master, publish } = await fixture(t);
    const { database: readCopy } = await authDatabase(t, connection);
    const [original] = await publish(admitCard);
    const [correction] = await publish({
      ...admitCard,
      slug: 'example-admit-card-correction',
      sourceItemKey: 'notice-2026-02:correction',
      supersedesUpdateId: original.id,
    });
    for (const entityId of [correction.id, original.id, original.id]) {
      await applySyncEvent(
        { entityType: 'RECRUITMENT_UPDATE', entityId },
        master,
        readCopy,
        {},
      );
    }
    const copied = await readCopy.recruitmentUpdate.findUniqueOrThrow({
      where: { id: correction.id },
    });
    assert.equal(copied.supersedesUpdateId, original.id);
  },
);

test(
  'published update listing can continue after the first page',
  { skip: !connection },
  async (t) => {
    const { app, publish } = await fixture(t);
    await publish(admitCard, result('second-panel'), {
      ...result('private-panel'),
      publicationStatus: 'DRAFT',
    });
    const first = (await app.inject(`${publicUrl}?limit=1`)).json();
    assert.equal(first.items.length, 1);
    assert.ok(first.nextCursor);
    const second = (
      await app.inject(`${publicUrl}?limit=1&cursor=${first.nextCursor}`)
    ).json();
    assert.equal(second.items.length, 1);
    assert.equal(second.nextCursor, null);
    assert.deepEqual(
      new Set([...first.items, ...second.items].map((item) => item.slug)),
      new Set([admitCard.slug, 'second-panel']),
    );
  },
);

test(
  'late job linkage and post-scoped edits converge on the read copy',
  { skip: !connection },
  async (t) => {
    assert.ok(connection);
    const redis = new RedisStreamTestServer();
    await redis.start();
    t.after(() => redis.stop());
    const {
      database: master,
      linkPost,
      publish,
    } = await fixture(t, { SYNC_REDIS_URL: redis.url });
    const { database: readCopy } = await authDatabase(t, connection);
    const publicApp = buildApp(undefined, { AUTH_ENABLED: 'false' }, readCopy);
    t.after(() => publicApp.close());

    async function latest() {
      const entry = redis.getStreamEntries(SYNC_STREAM_KEY).at(-1);
      assert.ok(entry);
      const event = parseStreamEvent(entry.message);
      assert.ok(event);
      return event;
    }

    const [admit] = await publish(admitCard);
    await applySyncEvent(await latest(), master, readCopy, {});
    const postId = await linkPost(
      admitCard.recruitment.identityKey,
      'local-linked-job',
    );
    const sourceEvent = await latest();
    assert.equal(sourceEvent.entityType, 'SOURCE');

    const scoped = result('local-scoped-result', [postId]);
    await publish(scoped);
    const updateEvent = await latest();
    assert.equal(updateEvent.entityType, 'RECRUITMENT_UPDATE');
    for (const event of [updateEvent, sourceEvent, updateEvent]) {
      await applySyncEvent(event, master, readCopy, {});
    }
    const detail = (await publicApp.inject(detailUrl)).json();
    assert.equal(detail.id, admit.id);
    assert.deepEqual(
      detail.relatedJobs.map((job: { slug: string }) => job.slug),
      ['local-linked-job'],
    );
    const jobUrl = '/api/jobs/local-linked-job/exam-updates';
    const placement = async () =>
      new Set(
        (await publicApp.inject(jobUrl))
          .json()
          .items.map((item: { slug: string }) => item.slug),
      );
    assert.deepEqual(await placement(), new Set([admitCard.slug, scoped.slug]));

    await publish({ ...scoped, postIds: [] });
    await applySyncEvent(await latest(), master, readCopy, {});
    assert.deepEqual(await placement(), new Set([admitCard.slug]));
    assert.equal(
      (await publicApp.inject(`${publicUrl}/${scoped.slug}`)).statusCode,
      200,
    );
  },
);

test(
  'structured official schedules and scorecard windows survive import',
  { skip: !connection },
  async (t) => {
    const { publish, detail } = await fixture(t);
    const examSchedule = { dates: ['2026-02-01', '2026-02-03'] };
    const scorecard = {
      url: 'https://ssc.gov.in/example-scorecard',
      opensAt: '2026-03-01T00:00:00.000Z',
      closesAt: '2026-03-07T00:00:00.000Z',
    };
    const shortlist = result('structured-result');
    const imported = await publish(
      {
        ...admitCard,
        details: {
          ...admitCard.details,
          examSchedule,
          requiredDocuments: ['Photo ID'],
          reportingInstructions: 'Report an hour before the exam.',
          officialHelpUrl: 'https://ssc.gov.in/example-help',
        },
      },
      {
        ...shortlist,
        details: {
          ...shortlist.details,
          scorecard,
          nextStage: 'Interview',
          nextStepDeadline: '2026-03-10T00:00:00.000Z',
          provisionalConditions: ['Subject to document verification'],
        },
      },
    );
    assert.deepEqual(
      imported.map((item: { status: string }) => item.status),
      ['SUCCEEDED', 'SUCCEEDED'],
    );
    assert.deepEqual((await detail()).details.examSchedule, examSchedule);
    assert.deepEqual(
      (await detail(shortlist.slug)).details.scorecard,
      scorecard,
    );
  },
);

test(
  'a notice without an official recruitment reference needs explicit identity confirmation',
  { skip: !connection },
  async (t) => {
    const { app, detail, publish } = await fixture(t);
    const item = {
      ...admitCard,
      recruitment: { ...admitCard.recruitment, advertisementNumber: null },
    };
    const [held] = await publish(item);
    assert.equal(held.status, 'SUCCEEDED');
    assert.equal((await app.inject(detailUrl)).statusCode, 404);

    const [verified] = await publish({
      ...item,
      recruitmentIdentityConfirmed: true,
    });
    assert.equal(verified.id, held.id);
    assert.equal((await detail()).id, held.id);
  },
);

test(
  'public search matches an official advert or exam name with the selected kind',
  { skip: !connection },
  async (t) => {
    const { app, publish } = await fixture(t);
    await publish(admitCard, result('searchable-result'));
    for (const [q, kind, expected] of [
      ['EXAMPLE/2025', 'RESULTS', 'searchable-result'],
      ['Graduate Examination', 'ADMIT_CARDS', admitCard.slug],
    ]) {
      const response = await app.inject(
        `${publicUrl}?${new URLSearchParams({ q, kind })}`,
      );
      assert.equal(response.statusCode, 200);
      assert.deepEqual(
        response.json().items.map((item: { slug: string }) => item.slug),
        [expected],
      );
    }
    const unrelated = await app.inject(`${publicUrl}?q=EXAMPLE%2F2026`);
    assert.equal(unrelated.statusCode, 200);
    assert.deepEqual(unrelated.json().items, []);
  },
);

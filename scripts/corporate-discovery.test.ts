import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseCorporateRevalidationQuery,
  notifyCorporateRevalidated,
} from '../src/lib/notify-jobs-revalidation.js';
import { isIndexNowEligiblePath } from '../src/lib/indexnow.js';

test('corporate revalidation only accepts public paths', () => {
  assert.deepEqual(
    parseCorporateRevalidationQuery(
      new URLSearchParams('scope=corporate&path=/corporate/jobs/job-one'),
    ),
    ['/corporate/jobs/job-one', '/sitemap.xml'],
  );
  assert.equal(
    parseCorporateRevalidationQuery(
      new URLSearchParams('scope=corporate&path=/corporate/saved'),
    ),
    null,
  );
  assert.equal(isIndexNowEligiblePath('/corporate/saved'), false);
});

test('failed IndexNow delivery cannot fail corporate revalidation', async () => {
  const original = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return new Response(null, { status: requests === 1 ? 200 : 400 });
  };
  try {
    assert.equal(
      await notifyCorporateRevalidated(
        {
          FRONTEND_REVALIDATE_URL: 'http://localhost/revalidate',
          INGEST_TOKEN: 'test',
          INDEXNOW_KEY: 'test-key-123',
          NODE_ENV: 'production',
        },
        ['/corporate/jobs/job-one'],
        ['/corporate/jobs/job-one'],
      ),
      true,
    );
    assert.equal(requests, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('changed pages ignore fresh checks and exclude noindex from submissions', async () => {
  const { changedCorporatePages } =
    await import('../src/lib/corporate-jobs/discovery.js');
  const old = [
    {
      path: '/corporate/jobs/one',
      indexable: true,
      content: { title: 'Old', lastCheckedAt: 'yesterday' },
    },
    {
      path: '/corporate/jobs/two',
      indexable: false,
      content: { title: 'Old' },
    },
  ];
  const next = [
    {
      path: '/corporate/jobs/one',
      indexable: true,
      content: { title: 'Old', lastCheckedAt: 'today' },
    },
    {
      path: '/corporate/jobs/two',
      indexable: false,
      content: { title: 'New' },
    },
    {
      path: '/corporate/jobs/three',
      indexable: true,
      content: { title: 'New' },
    },
  ];
  assert.deepEqual(changedCorporatePages(old, next), {
    paths: ['/corporate/jobs/two', '/corporate/jobs/three'],
    indexable: ['/corporate/jobs/three'],
  });
});

test('worker submits a changed role once and keeps sync successful on IndexNow failure', async () => {
  const { applySyncEvent } = await import('../src/worker/sync-worker.js');
  const role = {
    id: 'r1',
    name: 'Developer',
    field: 'SOFTWARE',
    key: 'developer',
    stages: [],
  };
  let copied: typeof role | null = null;
  const master = { corporateRole: { findUnique: async () => role } };
  const tx = {
    $executeRaw: async () => undefined,
    corporateRole: {
      findUnique: async () => copied,
      createMany: async () => undefined,
    },
  };
  const slave = {
    $transaction: async (run: (value: typeof tx) => Promise<unknown>) => {
      const result = await run(tx);
      copied = structuredClone(role);
      return result;
    },
  };
  const original = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    return new Response(null, { status: requests.length === 1 ? 200 : 400 });
  };
  try {
    const env = {
      FRONTEND_REVALIDATE_URL: 'http://localhost/revalidate',
      INGEST_TOKEN: 'test',
      INDEXNOW_KEY: 'test-key-123',
      NODE_ENV: 'production',
    };
    await applySyncEvent(
      { entityType: 'CORPORATE_ROLE', entityId: 'r1' },
      master as never,
      slave as never,
      env,
    );
    assert.equal(requests.length, 2);
    assert.match(requests[0], /scope=corporate/);
    await applySyncEvent(
      { entityType: 'CORPORATE_ROLE', entityId: 'r1' },
      master as never,
      slave as never,
      env,
    );
    assert.equal(requests.length, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('company sync batches changed public jobs and excludes noindex', async () => {
  const { applySyncEvent } = await import('../src/worker/sync-worker.js');
  const publishedAt = new Date();
  const jobs = ['one', 'two', 'hidden'].map((slug) => ({
    id: slug,
    slug,
    role: { id: 'role' },
    status: 'LIVE',
    publishedAt,
    closingDate: null,
    indexable: slug !== 'hidden',
  }));
  const company = { id: 'company', removalRequestedAt: null, jobs };
  const master = {
    corporateCompany: { findUnique: async () => structuredClone(company) },
  };
  let copied: typeof company | null = null;
  const tx = {
    $executeRaw: async () => undefined,
    corporateCompany: {
      findUnique: async () => copied,
      upsert: async () => undefined,
    },
    corporateJob: {
      deleteMany: async () => undefined,
      upsert: async () => undefined,
    },
    corporateRole: { createMany: async () => undefined },
  };
  const slave = {
    $transaction: async (run: (value: typeof tx) => Promise<unknown>) => {
      const result = await run(tx);
      copied = structuredClone(company);
      return result;
    },
  };
  const original = globalThis.fetch;
  const submissions: string[][] = [];
  globalThis.fetch = async (_url, init) => {
    if (init?.body) {
      const body: unknown = JSON.parse(String(init.body));
      if (
        body &&
        typeof body === 'object' &&
        'urlList' in body &&
        Array.isArray(body.urlList)
      )
        submissions.push(body.urlList as string[]);
    }
    return new Response(null, { status: 200 });
  };
  try {
    const env = {
      FRONTEND_REVALIDATE_URL: 'http://localhost/revalidate',
      INGEST_TOKEN: 'test',
      INDEXNOW_KEY: 'test-key-123',
      NODE_ENV: 'production',
    };
    await applySyncEvent(
      { entityType: 'CORPORATE_COMPANY', entityId: 'company' },
      master as never,
      slave as never,
      env,
    );
    assert.deepEqual(submissions, [
      [
        'https://hodivo.app/corporate/jobs',
        'https://hodivo.app/corporate/jobs/one',
        'https://hodivo.app/corporate/jobs/two',
      ],
    ]);
    await applySyncEvent(
      { entityType: 'CORPORATE_COMPANY', entityId: 'company' },
      master as never,
      slave as never,
      env,
    );
    assert.equal(submissions.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('a role is submitted only when its page has something to show', async () => {
  const { syncCorporateRole } =
    await import('../src/lib/corporate-jobs/sync-role.js');
  const submitted = async (stages: unknown[]) => {
    const role = { id: 'r1', name: 'Developer', stages };
    const tx = {
      $executeRaw: async () => undefined,
      corporateRole: {
        findUnique: async () => null,
        createMany: async () => undefined,
      },
      corporateRoleStage: { upsert: async () => undefined },
      corporateStageLink: { upsert: async () => undefined },
    };
    const master = { corporateRole: { findUnique: async () => role } };
    const slave = {
      $transaction: async (run: (value: typeof tx) => Promise<unknown>) =>
        run(tx),
    };
    const result = await syncCorporateRole(
      'r1',
      master as never,
      slave as never,
    );
    return result.indexable.length;
  };
  const link = { id: 'l1', retiredAt: null };
  const stage = { id: 's1', retiredAt: null, videos: [], links: [link] };
  assert.equal(await submitted([]), 0);
  assert.equal(await submitted([{ ...stage, links: [] }]), 0);
  assert.equal(await submitted([stage]), 1);
});

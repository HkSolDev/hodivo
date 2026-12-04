import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createPublicJobsCache,
  type PublicJobsRedisClient,
} from '../src/lib/public-jobs-cache.js';
import type { prismaRead } from '../src/db.js';

function createMemoryRedis() {
  const store = new Map<string, string>();
  const gets: string[] = [];
  const sets: string[] = [];
  const client: PublicJobsRedisClient = {
    isReady: true,
    isOpen: true,
    get: (async (key: string) => {
      gets.push(key);
      return store.get(key) ?? null;
    }) as PublicJobsRedisClient['get'],
    set: (async (key: string, value: string) => {
      sets.push(key);
      store.set(key, value);
      return 'OK';
    }) as PublicJobsRedisClient['set'],
    hGetAll: (async () => ({})) as PublicJobsRedisClient['hGetAll'],
    destroy: () => {},
  };
  return { client, store, gets, sets };
}

const samplePost = {
  id: 'post-cuid-123',
  slug: 'assistant-officer-2026-cuid123',
  postName: 'Assistant Officer',
  organization: 'Example Commission',
  postGroup: null,
  payLevel: null,
  vacancies: 10,
  applicationLastDate: null,
  officialPostedDate: null,
  ageAsOnDate: null,
  minAge: null,
  maxAge: null,
  educationRequired: 'Graduate',
  minEducationLevel: 'BACHELORS',
  minMarksPercent: null,
  source: {
    name: 'Example Notice',
    url: 'https://example.gov.in/notice',
    notificationPdfUrl: 'https://example.gov.in/notice.pdf',
    officialSiteUrl: 'https://example.gov.in',
    applyUrl: null,
    fetchedAt: new Date('2026-11-30T00:00:00.000Z'),
  },
  reviewedDetails: null,
  eligibilityRules: null,
  categoryRelaxationApplies: false,
  categoryRelaxationRules: null,
};

await test('readDetail resolves readable slugs and shares canonical Redis key with id', async () => {
  const { client, gets, sets } = createMemoryRedis();
  const cache = createPublicJobsCache('redis://127.0.0.1:6379', client);
  const rawCalls: { sql: string; values: unknown[] }[] = [];
  let findUniqueCalls = 0;
  let papersRev = 'papers-1';

  const fakeDb = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join('?');
      rawCalls.push({ sql, values });
      const lookup = values[0];
      if (lookup === samplePost.id || lookup === samplePost.slug) {
        return [{ id: samplePost.id, post: '101', source: '202', papersRev }];
      }
      return [];
    },
    post: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; slug?: string };
      }) => {
        findUniqueCalls += 1;
        if (where.id === samplePost.id || where.slug === samplePost.slug) {
          return samplePost;
        }
        return null;
      },
    },
  } as unknown as typeof prismaRead;

  const bySlug = await cache.readDetail(samplePost.slug, fakeDb);
  assert.equal(bySlug?.id, samplePost.id);
  assert.equal(bySlug?.slug, samplePost.slug);
  assert.equal(findUniqueCalls, 2);
  assert.ok(rawCalls[0]?.sql.includes('OR p.slug ='));
  assert.equal(
    sets[0],
    `hodivo:jobs:detail:v3:${samplePost.id}:101:202:papers-1`,
  );

  // Reading by canonical id hits the same Redis entry without querying Prisma findUnique.
  const byId = await cache.readDetail(samplePost.id, fakeDb);
  assert.equal(byId?.id, samplePost.id);
  assert.equal(byId?.slug, samplePost.slug);
  assert.equal(findUniqueCalls, 2);
  assert.deepEqual(gets, [
    `hodivo:jobs:detail:v3:${samplePost.id}:101:202:papers-1`,
    `hodivo:jobs:detail:v3:${samplePost.id}:101:202:papers-1`,
  ]);

  papersRev = 'papers-2';
  const refreshed = await cache.readDetail(samplePost.slug, fakeDb);
  assert.equal(refreshed?.id, samplePost.id);
  assert.equal(findUniqueCalls, 4);
  assert.equal(
    sets[1],
    `hodivo:jobs:detail:v3:${samplePost.id}:101:202:papers-2`,
  );

  const missing = await cache.readDetail('missing-slug-2026-00000000', fakeDb);
  assert.equal(missing, null);
  cache.close();
});

await test('readListing bypasses unfiltered open cache for state and non-open status filters', async () => {
  const { client, gets, sets } = createMemoryRedis();
  const cache = createPublicJobsCache('redis://127.0.0.1:6379', client);
  const seenWhere: unknown[] = [];

  const fakeDb = {
    $queryRaw: async () => [{ revision: 'rev-1' }],
    $transaction: async (
      fn: (tx: {
        post: {
          count: (args: { where: unknown }) => Promise<number>;
          findMany: (args: { where: unknown }) => Promise<unknown[]>;
        };
      }) => Promise<unknown>,
    ) =>
      fn({
        post: {
          count: async ({ where }) => {
            seenWhere.push(where);
            return 1;
          },
          findMany: async () => [samplePost],
        },
      }),
  } as unknown as typeof prismaRead;

  // Default open listing warms the unfiltered cache.
  const openFirst = await cache.readListing(
    1,
    30,
    { q: '', qualification: '', sort: 'newest' },
    fakeDb,
  );
  assert.equal(openFirst.data.length, 1);
  assert.equal(sets.length, 1);

  // Explicit status: 'open' shares that unfiltered cache.
  await cache.readListing(
    1,
    30,
    { q: '', qualification: '', sort: 'newest', status: 'open' },
    fakeDb,
  );
  assert.equal(seenWhere.length, 1);
  assert.equal(gets.length, 2);

  // State filter must bypass the unfiltered cache and query DB directly.
  await cache.readListing(
    1,
    30,
    { q: '', qualification: '', sort: 'newest', state: 'Rajasthan' },
    fakeDb,
  );
  assert.equal(seenWhere.length, 2);
  assert.equal(gets.length, 2);

  // Closed and all statuses must also bypass the unfiltered open-jobs cache.
  await cache.readListing(
    1,
    30,
    { q: '', qualification: '', sort: 'newest', status: 'closed' },
    fakeDb,
  );
  await cache.readListing(
    1,
    30,
    { q: '', qualification: '', sort: 'newest', status: 'all' },
    fakeDb,
  );
  assert.equal(seenWhere.length, 4);
  assert.equal(gets.length, 2);
  assert.equal(sets.length, 1);

  cache.close();
});

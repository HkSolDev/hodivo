import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import Fastify from 'fastify';
import type { PrismaClient } from '../generated/prisma/index.js';
import { registerImportStudyResourcesRoute } from '../src/routes/import-study-resources.js';

const token = 'fictional-study-resources-import-token';
const book = {
  postId: 'post-1',
  title: 'Example Reference Book',
  asin: '9349015269',
  reason: 'Covers Constitutional Law.',
};

/** Stands in for the four tables, keyed the same way the real unique columns are. */
function fakeDatabase() {
  const offers = new Map<string, { resourceId: string; url: string }>();
  const links = new Map<string, string>();
  const tx = {
    syncOutbox: { create: async () => ({}) },
    post: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === 'post-1' ? { id: 'post-1', sourceId: 's1' } : null,
    },
    studyResourceProvider: { upsert: async () => ({}) },
    studyResourceOffer: {
      upsert: async ({ create }: { create: Record<string, string> }) => {
        const saved = offers.get(create.offerKey) ?? {
          resourceId: `resource-${offers.size + 1}`,
          url: create.destinationUrl,
        };
        offers.set(create.offerKey, saved);
        return saved;
      },
    },
    postStudyRecommendation: {
      upsert: async ({ create }: { create: Record<string, string> }) => {
        links.set(`${create.postId}:${create.resourceId}`, create.reason);
      },
    },
  };
  const database = {
    $transaction: async (run: (client: typeof tx) => unknown) => run(tx),
  } as unknown as PrismaClient;
  return { database, offers, links };
}

function server(t: TestContext, database: PrismaClient) {
  const app = Fastify();
  registerImportStudyResourcesRoute(app, { INGEST_TOKEN: token }, database);
  t.after(() => app.close());
  return (payload: object, auth = `Bearer ${token}`) =>
    app.inject({
      method: 'POST',
      url: '/api/admin/import-study-resources',
      headers: { authorization: auth },
      payload,
    });
}

test('rejects a missing or wrong token without writing', async (t) => {
  const store = fakeDatabase();
  const post = server(t, store.database);
  const response = await post({ recommendations: [book] }, 'Bearer wrong');
  assert.equal(response.statusCode, 401);
  assert.equal(store.links.size, 0);
});

test('saves a book once, with the affiliate tag, however often it is sent', async (t) => {
  const store = fakeDatabase();
  const post = server(t, store.database);
  await post({ recommendations: [book] });
  const again = await post({ recommendations: [book] });
  assert.equal(again.json().succeeded, 1);
  assert.equal(store.offers.size, 1);
  assert.equal(store.links.size, 1);
  assert.equal(
    store.offers.get('9349015269')?.url,
    'https://www.amazon.in/dp/9349015269?tag=hodivo-21',
  );
});

test('a product without an Amazon ID gets a search link, saved once', async (t) => {
  const store = fakeDatabase();
  const post = server(t, store.database);
  const named = {
    ...book,
    asin: undefined,
    searchQuery: 'Example Guide Author',
  };
  await post({ recommendations: [named] });
  await post({ recommendations: [named] });
  assert.equal(store.offers.size, 1);
  assert.equal(
    store.offers.get('search:example guide author')?.url,
    'https://www.amazon.in/s?k=Example%20Guide%20Author&tag=hodivo-21',
  );
});

test('a bad item fails alone', async (t) => {
  const store = fakeDatabase();
  const post = server(t, store.database);
  const response = await post({
    recommendations: [
      { ...book, asin: 'nope' },
      { ...book, postId: 'missing' },
      book,
    ],
  });
  assert.equal(response.json().succeeded, 1);
  assert.equal(response.json().failed, 2);
  assert.equal(store.links.size, 1);
});

test('rejects an empty or oversized batch', async (t) => {
  const post = server(t, fakeDatabase().database);
  assert.equal((await post({ recommendations: [] })).statusCode, 400);
  const many = Array.from({ length: 51 }, () => book);
  assert.equal((await post({ recommendations: many })).statusCode, 400);
});

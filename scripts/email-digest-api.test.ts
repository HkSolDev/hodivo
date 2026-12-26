import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import Fastify from 'fastify';
import type { PrismaClient } from '../generated/prisma/index.js';
import { registerEmailDigestRoute } from '../src/email-digest/digest-route.js';

const token = 'fictional-email-digest-token-for-tests';

function server(t: TestContext, env: NodeJS.ProcessEnv) {
  const queries: string[] = [];
  const table = (name: string, rows: object[] = []) => ({
    findMany: async () => {
      queries.push(name);
      return rows;
    },
  });
  const database = {
    post: table('post', [
      {
        id: 'post-1',
        slug: 'clerk-2027',
        postName: 'Clerk',
        organization: null,
        publishedAt: new Date('2026-12-26T00:00:00Z'),
        applicationLastDate: new Date('2027-01-07T00:00:00Z'),
      },
    ]),
    recruitmentUpdate: table('update'),
    examPaper: table('paper'),
    mockTestSet: table('mock'),
    authUser: table('user', [
      {
        id: 'u1',
        email: 'fictional@example.test',
        name: 'Fictional',
        savedJobs: [{ postId: 'post-1' }],
        appliedJobs: [{ postId: 'post-1' }],
      },
    ]),
  } as unknown as PrismaClient;
  const app = Fastify();
  registerEmailDigestRoute(app, env, database);
  t.after(() => app.close());
  const get = (auth: string, query = '') =>
    app.inject({
      url: `/api/admin/email-digest${query}`,
      headers: { authorization: `Bearer ${auth}` },
    });
  return { get, queries };
}

test('rejects other tokens before reading anyone', async (t) => {
  const upload = 'fictional-upload-token-that-must-not-work';
  const { get, queries } = server(t, {
    DIGEST_TOKEN: token,
    INGEST_TOKEN: upload,
  });
  assert.equal((await get(upload)).statusCode, 401);
  assert.equal((await get('')).statusCode, 401);
  assert.deepEqual(queries, []);
});

test('is unavailable until its token is set', async (t) => {
  const { get } = server(t, {});
  assert.equal((await get(token)).statusCode, 503);
});

test('returns items with links and users with tracked jobs', async (t) => {
  const { get } = server(t, { DIGEST_TOKEN: token });
  const response = await get(token);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const body = response.json();
  assert.equal(body.items[0].url, 'https://hodivo.app/jobs/clerk-2027');
  assert.equal(body.items[0].closingDate, '2027-01-07');
  assert.deepEqual(body.users[0].trackedPostIds, ['post-1']);
  assert.equal(body.nextCursor, null);
});

test('rejects a bad, very old or future date', async (t) => {
  const { get } = server(t, { DIGEST_TOKEN: token });
  assert.equal((await get(token, '?since=soon')).statusCode, 400);
  assert.equal((await get(token, '?since=2000-01-01')).statusCode, 400);
  assert.equal((await get(token, '?since=2999-01-01')).statusCode, 400);
});

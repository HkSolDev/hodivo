import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createClient } from 'redis';
import { buildApp } from '../src/app.js';
import type { AppAuth } from '../src/auth/auth.js';
import { prisma, prismaRead } from '../src/db.js';
import { SYNC_STREAM_KEY } from '../src/lib/sync-queue.js';
import { publishPendingOutbox } from '../src/lib/sync-outbox.js';
import { consumeSyncStreamOnce } from '../src/worker/sync-worker.js';

test(
  'advertiser writes reach replica reads through the outbox and Redis worker',
  {
    skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1',
  },
  async (context) => {
    for (const [url, port] of [
      [process.env.DATABASE_URL, '55432'],
      [process.env.SLAVE_DATABASE_URL, '55433'],
    ]) {
      const db = new URL(url ?? '');
      assert.equal(db.hostname, '127.0.0.1');
      assert.equal(db.port, port);
      assert.equal(db.pathname, '/hodivo');
    }
    const redisUrl = 'redis://127.0.0.1:56379/15';
    const redis = createClient({
      url: redisUrl,
      socket: { reconnectStrategy: false },
    });
    await redis.connect();
    context.after(() => redis.quit().then(() => {}));
    assert.equal(
      await redis.exists(SYNC_STREAM_KEY),
      0,
      'Fixture stream must be empty',
    );
    const id = randomUUID();
    const draftId = randomUUID();
    const origin = 'http://localhost:8080';
    let sessionUser: string | null = id;
    const auth = {
      options: { baseURL: origin },
      api: {
        getSession: async () =>
          sessionUser
            ? {
                user: { id: sessionUser },
                session: { expiresAt: new Date(Date.now() + 60_000) },
              }
            : null,
      },
    } as unknown as AppAuth;
    process.env.NODE_ENV = 'development';
    process.env.HODIVO_LOCAL_AUTH = '1';
    const env = { SYNC_REDIS_URL: redisUrl };
    const app = buildApp(auth, env);
    const draftPath = '/api/ad-drafts/' + draftId;
    const campaignsPath = '/api/ad-campaigns';
    const publish = () =>
      publishPendingOutbox({ entityTypes: ['ADVERTISER'], entityId: id, env });
    const consume = () => consumeSyncStreamOnce({ env });
    try {
      await prisma.authUser.create({
        data: { id, name: 'Replica fixture', email: id + '@example.test' },
      });
      const draft = await app.inject({
        method: 'PUT',
        url: draftPath,
        headers: { origin },
        payload: {
          format: 'text',
          headline: 'Replica fixture',
          destinationUrl: 'https://example.test/practice',
          description: '',
          businessName: '',
          sizes: ['tall'],
          artwork: {},
        },
      });
      assert.equal(draft.statusCode, 200, draft.body);
      const save = (budgetPaise: number) =>
        app.inject({
          method: 'POST',
          url: campaignsPath,
          headers: { origin },
          payload: { draftId, budgetPaise },
        });
      const saved = await save(100);
      assert.equal(saved.statusCode, 200, saved.body);
      assert.deepEqual((await app.inject(campaignsPath)).json(), []);
      assert.equal((await app.inject(draftPath)).statusCode, 404);
      assert.equal((await publish()).markedSent, 2);
      assert.deepEqual(await consume(), { processed: 1, acked: 1 });
      assert.deepEqual((await app.inject(campaignsPath)).json(), [
        saved.json(),
      ]);
      assert.equal((await app.inject(draftPath)).statusCode, 200);

      sessionUser = randomUUID();
      assert.deepEqual((await app.inject(campaignsPath)).json(), []);
      assert.equal((await app.inject(draftPath)).statusCode, 404);
      sessionUser = null;
      assert.equal((await app.inject(campaignsPath)).statusCode, 401);
      sessionUser = id;

      const updated = await save(200);
      assert.equal(updated.statusCode, 200, updated.body);
      const removed = await app.inject({
        method: 'DELETE',
        url: draftPath,
        headers: { origin },
      });
      assert.equal(removed.statusCode, 204);
      assert.deepEqual((await app.inject(campaignsPath)).json(), [
        saved.json(),
      ]);
      assert.equal((await publish()).markedSent, 2);
      assert.deepEqual(await consume(), { processed: 1, acked: 1 });
      assert.deepEqual((await app.inject(campaignsPath)).json(), [
        updated.json(),
      ]);
      assert.equal((await app.inject(draftPath)).statusCode, 404);
    } finally {
      await app.close();
      await prismaRead.authUser.deleteMany({ where: { id } });
      await prisma.authUser.deleteMany({ where: { id } });
      await prisma.syncOutbox.deleteMany({
        where: { entityType: 'ADVERTISER', entityId: id },
      });
      await redis.del(SYNC_STREAM_KEY);
      await Promise.all([prisma.$disconnect(), prismaRead.$disconnect()]);
    }
  },
);

import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import type { PrismaClient } from '../generated/prisma/index.js';
import type { AppAuth } from '../src/auth/auth.js';
import type { SyncEvent } from '../src/lib/sync-queue.js';
import { publishPendingOutbox } from '../src/lib/sync-outbox.js';
import { registerPrepProgressRoutes } from '../src/routes/prep-progress.js';
import { applySyncEvent, parseStreamEvent } from '../src/worker/sync-worker.js';

const origin = 'http://localhost:8080';
const courseId = 'in-gate-electrical';
const itemId = courseId + '/engineering-mathematics/linear-algebra';
const topic = { courseId, itemId };
const path = '/api/progress/' + courseId + '/' + encodeURIComponent(itemId);
const query = '/api/progress?courseId=' + courseId;
type Row = typeof topic & { authUserId: string; done: boolean };
type Filter = { where: { authUserId: string; courseId?: string } };

function memoryDb() {
  let rows: Row[] = [];
  const events: { entityId: string; entityType: string }[] = [];
  const matches =
    ({ where }: Filter) =>
    (row: Row) =>
      row.authUserId === where.authUserId &&
      (!where.courseId || row.courseId === where.courseId);
  function existing(key: Row) {
    return rows.find(
      (row) =>
        row.authUserId === key.authUserId &&
        row.courseId === key.courseId &&
        row.itemId === key.itemId,
    );
  }
  const db = {
    async $transaction(run: (tx: unknown) => Promise<unknown>) {
      const before = structuredClone(rows);
      const length = events.length;
      try {
        return await run(db);
      } catch (error) {
        rows = before;
        events.length = length;
        throw error;
      }
    },
    $executeRaw: () => 1,
    authUser: {
      findUnique: ({ where }: { where: { id: string } }) => ({
        id: where.id,
        prepProgress: rows.filter((r) => r.authUserId === where.id),
      }),
      upsert: () => ({}),
    },
    prepProgress: {
      findMany: (args: Filter) =>
        rows
          .filter(matches(args))
          .map(({ itemId, done }) => ({ itemId, done })),
      count: (args: Filter) => rows.filter(matches(args)).length,
      upsert: ({
        create,
        update,
      }: {
        create: Row;
        update: { done: boolean };
      }) => {
        const row = existing(create);
        if (row) row.done = update.done;
        else rows.push(create);
      },
      createMany: ({
        data,
        skipDuplicates,
      }: {
        data: Row[];
        skipDuplicates?: boolean;
      }) => {
        const start = rows.length;
        for (const row of data) {
          if (skipDuplicates && existing(row)) continue;
          rows.push({ ...row });
        }
        return { count: rows.length - start };
      },
      deleteMany: (args: Filter) => {
        rows = rows.filter((row) => !matches(args)(row));
      },
    },
    syncOutbox: {
      create: ({ data }: { data: (typeof events)[number] }) =>
        events.push(data),
      findMany: () => [],
      count: () => events.length,
    },
  };
  return { database: db as unknown as PrismaClient, events, rows: () => rows };
}

function setup() {
  const master = memoryDb();
  const replica = memoryDb();
  const app = Fastify({ routerOptions: { maxParamLength: 128 } });
  let owner = 'alice';
  const auth = {
    options: { baseURL: origin },
    api: {
      getSession: async () =>
        owner
          ? {
              user: { id: owner },
              session: { expiresAt: new Date(Date.now() + 60000) },
            }
          : null,
    },
  } as unknown as AppAuth;
  registerPrepProgressRoutes(app, auth, master.database);
  const send = (
    method: 'PUT' | 'GET' | 'POST',
    url: string,
    payload?: object,
    source = origin,
  ) => app.inject({ method, url, headers: { origin: source }, payload });
  const sync = async () => {
    const event = parseStreamEvent({ ...master.events.at(-1) });
    assert.ok(event);
    await applySyncEvent(event, master.database, replica.database, {});
  };
  return {
    master,
    replica,
    send,
    sync,
    login: (id: string) => {
      owner = id;
    },
  };
}

test('session controls ownership and writes require same origin', async () => {
  const { send, login, master } = setup();
  login('');
  assert.equal((await send('GET', query)).statusCode, 401);
  assert.equal((await send('PUT', path, { done: true })).statusCode, 401);
  assert.equal(
    (await send('POST', '/api/progress/import', { items: [topic] })).statusCode,
    401,
  );
  login('alice');
  assert.equal(
    (await send('PUT', path, { done: true }, 'https://other.test')).statusCode,
    403,
  );
  assert.equal(
    (
      await send(
        'POST',
        '/api/progress/import',
        { items: [topic] },
        'https://other.test',
      )
    ).statusCode,
    403,
  );
  assert.equal(master.rows().length, 0);
});

test('idempotent save, owner isolation and a persistent untick across repeated imports', async () => {
  const { send, login, master, sync } = setup();
  for (const done of [true, true, false]) {
    const saved = await send('PUT', path, { done });
    assert.equal(saved.statusCode, 200);
    assert.equal(saved.json().done, done);
    assert.equal(master.rows().length, 1);
    assert.equal(master.events.at(-1)?.entityId, 'alice');
    await sync();
    const read = await send('GET', query);
    assert.equal(read.headers['cache-control'], 'no-store');
    assert.deepEqual(read.json(), { items: [{ itemId, done }] });
  }
  const stage = { courseId: 'engineer', itemId: 'engineer:phone-screen' };
  for (const imported of [1, 0]) {
    const result = await send('POST', '/api/progress/import', {
      items: [topic, stage, stage],
    });
    assert.deepEqual(result.json(), { imported });
  }
  await sync();
  assert.deepEqual((await send('GET', query)).json(), {
    items: [{ itemId, done: false }],
  });
  assert.deepEqual(
    (await send('GET', '/api/progress?courseId=engineer')).json(),
    { items: [{ itemId: stage.itemId, done: true }] },
  );
  login('bob');
  assert.deepEqual((await send('GET', query)).json(), { items: [] });
  assert.equal((await send('PUT', path, { done: true })).statusCode, 200);
  await sync();
  assert.deepEqual((await send('GET', query)).json(), {
    items: [{ itemId, done: true }],
  });
  login('alice');
  assert.deepEqual((await send('GET', query)).json(), {
    items: [{ itemId, done: false }],
  });
});

test('a fresh untick reads back at once and reaches the replica on retry', async () => {
  const { send, master, replica, sync } = setup();
  await send('PUT', path, { done: true });
  await sync();
  const saved = await send('PUT', path, { done: false });
  assert.deepEqual(saved.json(), { ...topic, done: false });
  // The replica has not caught up yet, but the user already sees the untick.
  assert.equal(replica.rows()[0]?.done, true);
  assert.deepEqual((await send('GET', query)).json(), {
    items: [{ itemId, done: false }],
  });
  const pending = master.events.at(-1);
  assert.ok(pending);
  Object.assign(master.database.syncOutbox, {
    findMany: () => [{ ...pending, id: 'pending' }],
  });
  const published: SyncEvent[] = [];
  const result = await publishPendingOutbox({
    database: master.database,
    publishEvents: async (events) => {
      published.push(...events);
      return new Set<string>();
    },
  });
  assert.deepEqual(published, [
    { entityType: 'PREP_PROGRESS', entityId: 'alice' },
  ]);
  assert.equal(result.markedSent, 0);
  await sync();
  assert.equal(replica.rows()[0]?.done, false);
});

test('storage errors are private and retryable', async () => {
  const { send, master } = setup();
  Object.assign(master.database.prepProgress, {
    findMany: () => {
      throw new Error('private storage details');
    },
  });
  const read = await send('GET', query);
  assert.equal(read.statusCode, 503);
  assert.equal(read.headers['cache-control'], 'no-store');
  assert.doesNotMatch(read.body, /private storage details/);
});

test('bad input rejects the entire request', async () => {
  const { send, master } = setup();
  for (const url of [
    '/api/progress',
    query + '&courseId=x',
    '/api/progress?courseId=bad%20id',
  ]) {
    assert.equal((await send('GET', url)).statusCode, 400);
  }
  for (const payload of [{}, { done: 'false' }, { done: 1 }, { done: null }]) {
    assert.equal((await send('PUT', path, payload)).statusCode, 400);
  }
  assert.equal(
    (await send('PUT', '/api/progress/a/%2E%2E%2Fbad', { done: true }))
      .statusCode,
    400,
  );
  for (const items of [
    null,
    {},
    [null],
    [topic, { ...topic, itemId: 'a'.repeat(129) }],
    [{ courseId: 4, itemId }],
    [{ courseId, itemId: 'x?' }],
    Array(501).fill(topic),
  ]) {
    assert.equal(
      (await send('POST', '/api/progress/import', { items })).statusCode,
      400,
    );
  }
  assert.equal(master.rows().length, 0);
  assert.equal(master.events.length, 0);
});

test('500 per import, 5000 per account including unticks, overflow rolls back', async () => {
  const { send, master, login } = setup();
  const items = Array.from({ length: 4999 }, (_, i) => ({
    courseId: 'other',
    itemId: String(i),
  }));
  master
    .rows()
    .push(
      ...items.map((item) => ({ ...item, authUserId: 'alice', done: false })),
    );
  const add = (items: object[]) =>
    send('POST', '/api/progress/import', { items });
  assert.equal(
    (await add([topic, { ...topic, itemId: 'extra' }])).statusCode,
    409,
  );
  assert.equal(master.rows().length, 4999);
  assert.equal(master.events.length, 0);
  assert.deepEqual((await add([topic, ...items.slice(0, 499)])).json(), {
    imported: 1,
  });
  assert.equal((await send('PUT', path, { done: false })).statusCode, 200);
  assert.equal((await send('PUT', path + '2', { done: true })).statusCode, 409);
  assert.equal(master.rows().length, 5000);
  login('bob');
  assert.equal((await send('PUT', path, { done: true })).statusCode, 200);
});

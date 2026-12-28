import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { registerAdminGovernmentPrepRoutes } from '../src/routes/admin-government-prep.js';
import { memoryDb } from './government-prep-memory-db.js';

const file = readFileSync('content/prep/government.json', 'utf8');
const origin = 'https://hodivo.test';

function admin(email = 'owner@hodivo.test') {
  const db = memoryDb();
  const app = Fastify();
  const auth = {
    options: { baseURL: origin },
    api: {
      getSession: async () => ({
        session: { expiresAt: new Date(Date.now() + 60_000) },
        user: { id: '1', email, name: 'Owner', emailVerified: true },
      }),
    },
  } as unknown as AppAuth;
  const env = { APTUS_REVIEW_OPERATOR_EMAILS: 'owner@hodivo.test' };
  registerAdminGovernmentPrepRoutes(app, auth, env, db.database);
  const post = (path: string, payload: object, from = origin) =>
    app.inject({
      method: 'POST',
      url: `/api/admin/government-prep${path}`,
      headers: { origin: from },
      payload,
    });
  return { app, db, post };
}

test('only an operator on our own site can publish', async () => {
  const stranger = admin('someone@else.test');
  assert.equal((await stranger.post('', JSON.parse(file))).statusCode, 403);
  const owner = admin();
  const foreign = await owner.post('', JSON.parse(file), 'https://evil.test');
  assert.equal(foreign.statusCode, 403);
  assert.deepEqual([...stranger.db.calls, ...owner.db.calls], []);
});

test('preview lists what changes and writes nothing', async () => {
  const { db, post } = admin();
  const preview = await post('/preview', JSON.parse(file));
  assert.equal(preview.statusCode, 200, preview.body);
  const { courses, removes } = preview.json();
  assert.equal(removes, false);
  assert.equal(courses[0].status, 'new');
  assert.ok(courses[0].videosAdded > 0);
  assert.deepEqual(db.calls, []);
  assert.equal((await post('/preview', { names: {} })).statusCode, 400);
});

test('removing anything needs a second confirmation', async () => {
  const { app, db, post } = admin();
  const data = JSON.parse(file);
  assert.equal((await post('', data)).statusCode, 200);
  const live = await app.inject('/api/admin/government-prep');
  assert.equal(live.json().courses.length, data.tracks.length);

  data.tracks = [data.tracks[0]];
  const refused = await post('', data);
  assert.equal(refused.statusCode, 409);
  assert.ok(
    refused
      .json()
      .courses.some((c: { status: string }) => c.status === 'removed'),
  );
  assert.equal(db.rows.tracks.length, live.json().courses.length);

  // A confirmation given for a smaller loss does not cover a bigger one.
  const { removalKey } = refused.json();
  const smaller = JSON.parse(file);
  smaller.tracks.pop();
  const stale = (await post('/preview', smaller)).json().removalKey;
  assert.notEqual(stale, removalKey);
  const again = await post(`?confirmRemovals=${stale}`, data);
  assert.equal(again.statusCode, 409);

  const confirmed = await post(`?confirmRemovals=${removalKey}`, data);
  assert.equal(confirmed.statusCode, 200);
  assert.equal(db.rows.tracks.length, 1);
});

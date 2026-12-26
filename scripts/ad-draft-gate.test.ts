import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { prismaRead } from '../src/db.js';
import { isAdDraftsEnabled } from '../src/lib/ad-artwork.js';
import { registerAdCampaignRoutes } from '../src/routes/ad-campaigns.js';
import { registerAdDraftRoutes } from '../src/routes/ad-drafts.js';

const ENV_KEYS = [
  'NODE_ENV',
  'HODIVO_LOCAL_AUTH',
  'AD_DRAFTS_ENABLED',
  'AD_ARTWORK_R2_BUCKET',
  'AD_ARTWORK_R2_ACCESS_KEY_ID',
  'AD_ARTWORK_R2_SECRET_ACCESS_KEY',
  'R2_ENDPOINT',
  'R2_ACCOUNT_ID',
  'R2_BUCKET',
] as const;

const VALID_R2 = {
  AD_ARTWORK_R2_BUCKET: 'private-artwork',
  AD_ARTWORK_R2_ACCESS_KEY_ID: 'fake-id',
  AD_ARTWORK_R2_SECRET_ACCESS_KEY: 'fake-secret',
  R2_ENDPOINT: 'https://r2.example.test',
};

function withEnv(t: TestContext, values: Record<string, string | undefined>) {
  const snapshot = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    snapshot.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of snapshot) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function fakeAuth(userId: string, origin: string): AppAuth {
  return {
    options: { baseURL: origin },
    api: {
      async getSession() {
        return {
          user: { id: userId },
          session: { expiresAt: new Date(Date.now() + 60_000) },
        };
      },
    },
  } as unknown as AppAuth;
}

test('isAdDraftsEnabled fails closed in production and preserves local mode', (t) => {
  withEnv(t, { NODE_ENV: 'production', ...VALID_R2 });
  assert.equal(isAdDraftsEnabled(), false);

  withEnv(t, { NODE_ENV: 'production', AD_DRAFTS_ENABLED: '1' });
  assert.equal(isAdDraftsEnabled(), false);

  withEnv(t, {
    NODE_ENV: 'production',
    AD_DRAFTS_ENABLED: '1',
    AD_ARTWORK_R2_BUCKET: 'private-artwork',
  });
  assert.equal(isAdDraftsEnabled(), false);

  withEnv(t, {
    NODE_ENV: 'production',
    AD_DRAFTS_ENABLED: '1',
    ...VALID_R2,
    R2_BUCKET: VALID_R2.AD_ARTWORK_R2_BUCKET,
  });
  assert.equal(isAdDraftsEnabled(), false);

  withEnv(t, {
    NODE_ENV: 'production',
    AD_DRAFTS_ENABLED: '1',
    ...VALID_R2,
    R2_BUCKET: 'public-papers',
  });
  assert.equal(isAdDraftsEnabled(), true);

  withEnv(t, { NODE_ENV: 'development', HODIVO_LOCAL_AUTH: '1' });
  assert.equal(isAdDraftsEnabled(), true);
});

test('draft routes stay closed when production flag is unset', async (t) => {
  withEnv(t, { NODE_ENV: 'production', ...VALID_R2 });
  const app = Fastify();
  t.after(() => app.close());
  registerAdDraftRoutes(app, fakeAuth('user-1', 'https://hodivo.app'));

  const list = await app.inject({ method: 'GET', url: '/api/ad-drafts' });
  assert.equal(list.statusCode, 503);
  assert.deepEqual(list.json(), { error: 'This draft is unavailable.' });

  const status = await app.inject({
    method: 'GET',
    url: '/api/ad-drafts/advertiser-status',
  });
  assert.equal(status.statusCode, 200);
  assert.deepEqual(status.json(), { isAdvertiser: false });
});

test('production R2 flag enables draft routes while keeping campaigns gated off', async (t) => {
  withEnv(t, {
    NODE_ENV: 'production',
    AD_DRAFTS_ENABLED: '1',
    ...VALID_R2,
    R2_BUCKET: 'public-papers',
  });

  const originalAdDraft = prismaRead.adDraft;
  const originalAuthUser = prismaRead.authUser;
  Object.defineProperty(prismaRead, 'adDraft', {
    configurable: true,
    value: { findMany: async () => [] },
  });
  Object.defineProperty(prismaRead, 'authUser', {
    configurable: true,
    value: {
      findUnique: async () => ({
        accountTags: ['ADVERTISER'],
        _count: { adDrafts: 1 },
      }),
    },
  });
  t.after(() => {
    Object.defineProperty(prismaRead, 'adDraft', {
      configurable: true,
      value: originalAdDraft,
    });
    Object.defineProperty(prismaRead, 'authUser', {
      configurable: true,
      value: originalAuthUser,
    });
  });

  const origin = 'https://hodivo.app';
  const auth = fakeAuth('user-1', origin);
  const app = Fastify();
  t.after(() => app.close());
  registerAdDraftRoutes(app, auth);
  registerAdCampaignRoutes(app, auth);

  const list = await app.inject({ method: 'GET', url: '/api/ad-drafts' });
  assert.equal(list.statusCode, 200);
  assert.deepEqual(list.json(), []);

  const status = await app.inject({
    method: 'GET',
    url: '/api/ad-drafts/advertiser-status',
  });
  assert.equal(status.statusCode, 200);
  assert.deepEqual(status.json(), { isAdvertiser: true });

  const campaigns = await app.inject({
    method: 'GET',
    url: '/api/ad-campaigns',
  });
  assert.equal(campaigns.statusCode, 200);
  assert.deepEqual(campaigns.json(), []);

  const createCampaign = await app.inject({
    method: 'POST',
    url: '/api/ad-campaigns',
    headers: { origin },
    payload: {
      draftId: 'd1b10dfe-242f-4370-b87a-4fe614fad106',
      budgetPaise: 10000,
    },
  });
  assert.equal(createCampaign.statusCode, 503);
  assert.deepEqual(createCampaign.json(), {
    error: 'Campaign setup is unavailable.',
  });
});

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { prisma, prismaRead } from '../src/db.js';
import {
  adArtworkDirectory,
  copyAdDraftArtworkToCampaign,
  readAdCampaignArtwork,
  readAdDraftArtwork,
  writeAdArtwork,
} from '../src/lib/ad-artwork.js';
import {
  campaignDetail,
  campaignSummary,
  getLocalCampaignArtwork,
  getLocalCampaignDetail,
  listLocalCampaigns,
  parseCampaignRequest,
  saveLocalCampaign,
} from '../src/lib/ad-campaign.js';
import { registerAdCampaignRoutes } from '../src/routes/ad-campaigns.js';
import { R2CopyError } from '../src/lib/r2-client.js';

function withEnv(
  t: test.TestContext,
  overrides: Record<string, string | undefined>,
) {
  for (const [key, value] of Object.entries(overrides)) {
    const previous = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
}

function mockPrismaProp<
  K extends
    'adCampaign' | 'adCampaignPaymentOrder' | 'adDraft' | '$transaction',
>(t: test.TestContext, key: K, value: unknown) {
  const prevDesc = Object.getOwnPropertyDescriptor(prisma, key);
  Object.defineProperty(prisma, key, {
    value,
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (prevDesc) {
      Object.defineProperty(prisma, key, prevDesc);
    } else {
      Reflect.deleteProperty(prisma, key);
    }
  });
}

test('campaign input requires a UUID and integer INR paise at or above ₹1', () => {
  const draftId = '30cef531-fe26-4efd-b061-c4cd77d900af';
  assert.deepEqual(parseCampaignRequest({ draftId, budgetPaise: 150 }), {
    draftId,
    budgetPaise: 150,
  });

  for (const budgetPaise of [
    99,
    100.5,
    '100',
    null,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    assert.equal(parseCampaignRequest({ draftId, budgetPaise }), null);
  }
  assert.equal(
    parseCampaignRequest({ draftId: 'missing', budgetPaise: 100 }),
    null,
  );
  assert.equal(
    parseCampaignRequest({
      draftId,
      budgetPaise: 100,
      authUserId: 'someone-else',
    }),
    null,
  );
});

test('copyAdDraftArtworkToCampaign copies locally, keeps source readable, and refuses overwrite', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  const owner = `local-copy-${randomUUID()}`;
  const draftId = randomUUID();
  const revision = randomUUID();
  const campaignId = randomUUID();
  const ownerHash = createHash('sha256').update(owner).digest('hex');
  t.after(async () => {
    await rm(join(tmpdir(), 'hodivo-local-ad-artwork', ownerHash), {
      recursive: true,
      force: true,
    });
    await rm(join(tmpdir(), 'hodivo-local-campaign-artwork', ownerHash), {
      recursive: true,
      force: true,
    });
  });

  const payload = '{"image":"local-draft"}';
  await writeAdArtwork('draft', owner, draftId, revision, payload);

  await copyAdDraftArtworkToCampaign(owner, draftId, revision, campaignId);

  assert.equal(await readAdDraftArtwork(owner, draftId, revision), payload);
  assert.equal(await readAdCampaignArtwork(owner, campaignId), payload);

  await assert.rejects(
    () => copyAdDraftArtworkToCampaign(owner, draftId, revision, campaignId),
    (err: unknown) =>
      err instanceof Error &&
      'code' in err &&
      (err as NodeJS.ErrnoException).code === 'EEXIST',
  );
});

test('copyAdDraftArtworkToCampaign uses server-side R2 CopyObject and falls back on 404 only', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: 'private-artwork',
    AD_ARTWORK_R2_ACCESS_KEY_ID: 'fake-id',
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: 'fake-secret',
    R2_ENDPOINT: 'https://r2.example.test',
    R2_BUCKET: 'public-papers',
  });

  const owner = `r2-copy-${randomUUID()}`;
  const draftId = randomUUID();
  const revision = randomUUID();
  const campaignId = randomUUID();
  const ownerHash = createHash('sha256').update(owner).digest('hex');
  t.after(async () => {
    await rm(join(tmpdir(), 'hodivo-local-ad-artwork', ownerHash), {
      recursive: true,
      force: true,
    });
  });

  const requests: Array<{
    method: string;
    path: string;
    copySource: string | null;
    body: string | null;
  }> = [];
  let mode: 'ok' | '503' | 'embedded-error' | '404' = 'ok';

  t.mock.method(
    globalThis,
    'fetch',
    async (input: URL | string, init?: RequestInit) => {
      const url = new URL(input);
      const headers = new Headers(init?.headers);
      requests.push({
        method: init?.method ?? 'GET',
        path: url.pathname,
        copySource: headers.get('x-amz-copy-source'),
        body: init?.body ? String(init.body) : null,
      });

      if (mode === '503') {
        return new Response(
          '<Error><Code>ServiceUnavailable</Code><Message>Try again</Message></Error>',
          { status: 503 },
        );
      }
      if (mode === 'embedded-error') {
        return new Response(
          '<Error><Code>InternalError</Code><Message>Copy failed</Message></Error>',
          { status: 200 },
        );
      }
      if (mode === '404' && headers.get('x-amz-copy-source')) {
        return new Response(
          '<Error><Code>NoSuchKey</Code><Message>Not found</Message></Error>',
          { status: 404 },
        );
      }
      if (init?.method === 'PUT' && headers.get('x-amz-copy-source')) {
        return new Response(
          '<CopyObjectResult><ETag>"abc"</ETag></CopyObjectResult>',
          {
            status: 200,
          },
        );
      }
      if (init?.method === 'PUT') {
        return new Response(null, { status: 200 });
      }
      return new Response(null, { status: 404 });
    },
  );

  // 1. Happy path: server-side PUT with x-amz-copy-source, no GET download
  await copyAdDraftArtworkToCampaign(owner, draftId, revision, campaignId);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'PUT');
  assert.equal(
    requests[0].path,
    `/private-artwork/campaign/${ownerHash}/${campaignId}/artwork.json`,
  );
  assert.equal(
    requests[0].copySource,
    `/private-artwork/draft/${ownerHash}/${draftId}/${revision}`,
  );
  assert.equal(
    requests.some((r) => r.method === 'GET'),
    false,
  );

  // 2. Non-404 HTTP error rethrows without local fallback
  const localDir = adArtworkDirectory('draft', owner, draftId);
  await mkdir(localDir, { recursive: true, mode: 0o700 });
  await writeFile(join(localDir, revision), '{"image":"legacy-local"}', 'utf8');

  mode = '503';
  const countBefore503 = requests.length;
  await assert.rejects(
    () => copyAdDraftArtworkToCampaign(owner, draftId, revision, campaignId),
    (err: unknown) => err instanceof R2CopyError && err.status === 503,
  );
  assert.equal(requests.length, countBefore503 + 1);

  // 3. Embedded 200 <Error> rethrows without local fallback
  mode = 'embedded-error';
  const countBeforeEmbedded = requests.length;
  await assert.rejects(
    () => copyAdDraftArtworkToCampaign(owner, draftId, revision, campaignId),
    (err: unknown) =>
      err instanceof R2CopyError &&
      err.status === 200 &&
      err.code === 'InternalError',
  );
  assert.equal(requests.length, countBeforeEmbedded + 1);

  // 4. 404 falls back to legacy local draft and uploads via PUT
  mode = '404';
  const countBefore404 = requests.length;
  await copyAdDraftArtworkToCampaign(owner, draftId, revision, campaignId);
  assert.equal(requests.length, countBefore404 + 2);
  assert.equal(requests[countBefore404].method, 'PUT');
  assert.ok(requests[countBefore404].copySource);
  assert.equal(requests[countBefore404 + 1].method, 'PUT');
  assert.equal(requests[countBefore404 + 1].copySource, null);
  assert.equal(requests[countBefore404 + 1].body, '{"image":"legacy-local"}');
});

test('saveLocalCampaign cleans up destination on proven uncommitted DB failure', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  const owner = `rollback-${randomUUID()}`;
  const draftId = randomUUID();
  const revision = randomUUID();
  const ownerHash = createHash('sha256').update(owner).digest('hex');
  const draftRoot = join(tmpdir(), 'hodivo-local-ad-artwork', ownerHash);
  const campaignRoot = join(
    tmpdir(),
    'hodivo-local-campaign-artwork',
    ownerHash,
  );
  t.after(async () => {
    await rm(draftRoot, { recursive: true, force: true });
    await rm(campaignRoot, { recursive: true, force: true });
  });

  const payload = '{"image":"draft-v1"}';
  await writeAdArtwork('draft', owner, draftId, revision, payload);

  const updatedAt = new Date('2026-12-24T10:00:00Z');
  mockPrismaProp(t, 'adCampaign', {
    findUnique: async () => null,
  });
  mockPrismaProp(t, 'adDraft', {
    findFirst: async () => ({
      creative: { format: 'image', headline: 'Test', artworkKey: revision },
      updatedAt,
    }),
  });
  mockPrismaProp(t, '$transaction', async () => {
    throw new Error('simulated tx failure');
  });

  await assert.rejects(
    () => saveLocalCampaign(owner, { draftId, budgetPaise: 500 }),
    /simulated tx failure/,
  );

  assert.equal(await readAdDraftArtwork(owner, draftId, revision), payload);
  const remaining = await readdir(campaignRoot).catch(() => []);
  assert.deepEqual(remaining, []);
});

test('saveLocalCampaign preserves campaign artwork when post-tx check finds committed row or throws', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  for (const checkBehavior of ['found', 'throws'] as const) {
    const owner = `ambiguous-${checkBehavior}-${randomUUID()}`;
    const draftId = randomUUID();
    const revision = randomUUID();
    const ownerHash = createHash('sha256').update(owner).digest('hex');
    const draftRoot = join(tmpdir(), 'hodivo-local-ad-artwork', ownerHash);
    const campaignRoot = join(
      tmpdir(),
      'hodivo-local-campaign-artwork',
      ownerHash,
    );
    t.after(async () => {
      await rm(draftRoot, { recursive: true, force: true });
      await rm(campaignRoot, { recursive: true, force: true });
    });

    const payload = `{"image":"${checkBehavior}"}`;
    await writeAdArtwork('draft', owner, draftId, revision, payload);

    const updatedAt = new Date('2026-12-24T10:00:00Z');
    mockPrismaProp(t, 'adCampaign', {
      findUnique: async (args: { where: { id?: string } }) => {
        if (args.where.id) {
          if (checkBehavior === 'throws') {
            throw new Error('primary DB unreachable');
          }
          return { id: args.where.id };
        }
        return null;
      },
    });
    mockPrismaProp(t, 'adDraft', {
      findFirst: async () => ({
        creative: { format: 'image', headline: 'Test', artworkKey: revision },
        updatedAt,
      }),
    });
    mockPrismaProp(t, '$transaction', async () => {
      throw new Error('ambiguous commit failure');
    });

    await assert.rejects(
      () => saveLocalCampaign(owner, { draftId, budgetPaise: 500 }),
      /ambiguous commit failure/,
    );

    const campaignDirs = await readdir(campaignRoot);
    assert.equal(campaignDirs.length, 1);
    const savedArtwork = await readFile(
      join(campaignRoot, campaignDirs[0], 'artwork.json'),
      'utf8',
    );
    assert.equal(savedArtwork, payload);
  }
});

test('saveLocalCampaign aborts and cleans up destination when draft changes before commit', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  const owner = `stale-${randomUUID()}`;
  const draftId = randomUUID();
  const revision = randomUUID();
  const ownerHash = createHash('sha256').update(owner).digest('hex');
  const draftRoot = join(tmpdir(), 'hodivo-local-ad-artwork', ownerHash);
  const campaignRoot = join(
    tmpdir(),
    'hodivo-local-campaign-artwork',
    ownerHash,
  );
  t.after(async () => {
    await rm(draftRoot, { recursive: true, force: true });
    await rm(campaignRoot, { recursive: true, force: true });
  });

  const payload = '{"image":"initial"}';
  await writeAdArtwork('draft', owner, draftId, revision, payload);

  const initialUpdatedAt = new Date('2026-12-24T10:00:00Z');
  let upsertCalled = false;

  mockPrismaProp(t, 'adCampaign', {
    findUnique: async () => null,
  });
  mockPrismaProp(t, 'adDraft', {
    findFirst: async () => ({
      creative: { format: 'image', headline: 'Test', artworkKey: revision },
      updatedAt: initialUpdatedAt,
    }),
  });
  mockPrismaProp(
    t,
    '$transaction',
    async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        adCampaign: {
          findUnique: async () => null,
          upsert: async () => {
            upsertCalled = true;
            throw new Error('upsert should not be called on stale draft');
          },
        },
        adDraft: {
          updateMany: async ({
            where,
          }: {
            where: { AND: { updatedAt: Date } };
          }) => {
            assert.deepEqual(where.AND.updatedAt, initialUpdatedAt);
            return { count: 0 };
          },
        },
      }),
  );

  const result = await saveLocalCampaign(owner, { draftId, budgetPaise: 500 });
  assert.equal(result, null);
  assert.equal(upsertCalled, false);
  assert.equal(await readAdDraftArtwork(owner, draftId, revision), payload);
  const remaining = await readdir(campaignRoot).catch(() => []);
  assert.deepEqual(remaining, []);
});

test('copyAdDraftArtworkToCampaign rethrows R2 404 NoSuchBucket without local fallback', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: 'private-artwork',
    AD_ARTWORK_R2_ACCESS_KEY_ID: 'fake-id',
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: 'fake-secret',
    R2_ENDPOINT: 'https://r2.example.test',
    R2_BUCKET: 'public-papers',
  });

  const owner = `r2-nosuchbucket-${randomUUID()}`;
  const draftId = randomUUID();
  const revision = randomUUID();
  const campaignId = randomUUID();
  const ownerHash = createHash('sha256').update(owner).digest('hex');
  t.after(async () => {
    await rm(join(tmpdir(), 'hodivo-local-ad-artwork', ownerHash), {
      recursive: true,
      force: true,
    });
  });

  const localDir = adArtworkDirectory('draft', owner, draftId);
  await mkdir(localDir, { recursive: true, mode: 0o700 });
  await writeFile(join(localDir, revision), '{"image":"legacy-local"}', 'utf8');

  let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls += 1;
    return new Response(
      '<Error><Code>NoSuchBucket</Code><Message>The specified bucket does not exist.</Message></Error>',
      { status: 404 },
    );
  });

  await assert.rejects(
    () => copyAdDraftArtworkToCampaign(owner, draftId, revision, campaignId),
    (err: unknown) =>
      err instanceof R2CopyError &&
      err.status === 404 &&
      err.code === 'NoSuchBucket',
  );
  assert.equal(fetchCalls, 1);
});

test('copyAdDraftArtworkToCampaign rejects with ENOENT on R2 404 NoSuchKey when no local file exists', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: 'private-artwork',
    AD_ARTWORK_R2_ACCESS_KEY_ID: 'fake-id',
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: 'fake-secret',
    R2_ENDPOINT: 'https://r2.example.test',
    R2_BUCKET: 'public-papers',
  });

  const owner = `r2-enoent-${randomUUID()}`;
  const draftId = randomUUID();
  const revision = randomUUID();
  const campaignId = randomUUID();

  let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls += 1;
    return new Response(
      '<Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>',
      { status: 404 },
    );
  });

  await assert.rejects(
    () => copyAdDraftArtworkToCampaign(owner, draftId, revision, campaignId),
    (err: unknown) =>
      err instanceof Error &&
      'code' in err &&
      (err as NodeJS.ErrnoException).code === 'ENOENT',
  );
  assert.equal(fetchCalls, 1);
});

const VALID_JPEG = `data:image/jpeg;base64,${Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9,
]).toString('base64')}`;

function mockPrismaReadProp<K extends 'adCampaign'>(
  t: test.TestContext,
  key: K,
  value: unknown,
) {
  const prevDesc = Object.getOwnPropertyDescriptor(prismaRead, key);
  Object.defineProperty(prismaRead, key, {
    value,
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (prevDesc) {
      Object.defineProperty(prismaRead, key, prevDesc);
    } else {
      Reflect.deleteProperty(prismaRead, key);
    }
  });
}

function fakeCampaignAuth(userId: string | null, origin: string): AppAuth {
  return {
    options: { baseURL: origin },
    api: {
      async getSession() {
        if (!userId) return null;
        return {
          user: { id: userId },
          session: { expiresAt: new Date(Date.now() + 60_000) },
        };
      },
    },
  } as unknown as AppAuth;
}

test('campaignDetail sanitizes creative fields and rejects non-https destination URLs', () => {
  const baseRow = {
    id: randomUUID(),
    draftId: randomUUID(),
    budgetPaise: 10000n,
    fundedPaise: 10000n,
    spentPaise: 0n,
    qualifiedViews: 12,
    qualifiedClicks: 2,
    razorpayOrderId: null,
    paymentOrder: { providerOrderId: 'order_123' },
  };

  const valid = campaignDetail({
    ...baseRow,
    creative: {
      format: 'image',
      headline: 'Mock tests',
      description: 'Practice daily',
      businessName: 'Hodivo',
      destinationUrl: 'https://hodivo.app/papers?year=2026',
      sizes: ['tall', 'unknown', 'wide', 'tall'],
      hasArtwork: true,
    },
  });
  assert.equal(valid.format, 'image');
  assert.deepEqual(valid.sizes, ['tall', 'wide']);
  assert.equal(valid.hasArtwork, true);
  assert.equal(valid.businessName, 'Hodivo');
  assert.equal(valid.description, 'Practice daily');
  assert.equal(valid.destinationUrl, 'https://hodivo.app/papers?year=2026');
  assert.equal(valid.destinationHostname, 'hodivo.app');

  for (const badUrl of [
    'http://hodivo.app',
    'javascript:alert(1)',
    'https://user:pass@hodivo.app',
    'not a url',
    123,
  ]) {
    const sanitized = campaignDetail({
      ...baseRow,
      creative: {
        format: 'unexpected',
        destinationUrl: badUrl,
        sizes: ['invalid'],
        hasArtwork: 'yes',
      },
    });
    assert.equal(sanitized.format, 'text');
    assert.deepEqual(sanitized.sizes, []);
    assert.equal(sanitized.hasArtwork, false);
    assert.equal(sanitized.destinationUrl, '');
    assert.equal(sanitized.destinationHostname, '');
  }
});

test('getLocalCampaignDetail enforces UUID validation and owner isolation', async (t) => {
  const owner = 'owner-detail-1';
  const campaignId = randomUUID();
  let capturedWhere: unknown;

  mockPrismaReadProp(t, 'adCampaign', {
    findFirst: async (args: { where: unknown }) => {
      capturedWhere = args.where;
      if (
        args.where &&
        typeof args.where === 'object' &&
        'authUserId' in args.where &&
        args.where.authUserId === owner
      ) {
        return {
          id: campaignId,
          draftId: randomUUID(),
          budgetPaise: 10000n,
          fundedPaise: 10000n,
          spentPaise: 0n,
          qualifiedViews: 0,
          qualifiedClicks: 0,
          razorpayOrderId: null,
          paymentOrder: null,
          creative: {
            format: 'text',
            headline: 'Owner campaign',
            destinationUrl: 'https://hodivo.app',
            sizes: ['compact'],
            hasArtwork: false,
          },
        };
      }
      return null;
    },
  });

  assert.equal(await getLocalCampaignDetail(owner, 'not-a-uuid'), null);
  assert.equal(capturedWhere, undefined);

  assert.equal(await getLocalCampaignDetail('other-user', campaignId), null);
  assert.deepEqual(capturedWhere, {
    id: campaignId,
    authUserId: 'other-user',
    deletedAt: null,
  });

  const detail = await getLocalCampaignDetail(owner, campaignId);
  assert.equal(detail?.id, campaignId);
  assert.equal(detail?.headline, 'Owner campaign');
  assert.equal(detail?.destinationHostname, 'hodivo.app');
  assert.equal(detail && 'usesWallet' in detail, false);

  withEnv(t, {
    HODIVO_AD_WALLET_ENABLED: '1',
    HODIVO_LOCAL_AUTH: undefined,
  });
  for (const [mode, usesWallet] of [
    ['LIVE', true],
    ['TEST', false],
  ] as const) {
    mockPrismaProp(t, 'adCampaignPaymentOrder', {
      findUnique: async () => ({ mode, acceptedPaymentId: 'pay_fixture' }),
    });
    const withWallet = await getLocalCampaignDetail(owner, campaignId);
    assert.equal(withWallet?.usesWallet, usesWallet);
  }
});

test('getLocalCampaignArtwork returns JPEG bytes for owner and null for non-owner, text campaign, or bad size', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  const owner = `artwork-owner-${randomUUID()}`;
  const campaignId = randomUUID();
  const textCampaignId = randomUUID();
  const ownerHash = createHash('sha256').update(owner).digest('hex');
  t.after(async () => {
    await rm(join(tmpdir(), 'hodivo-local-campaign-artwork', ownerHash), {
      recursive: true,
      force: true,
    });
  });

  await writeAdArtwork(
    'campaign',
    owner,
    campaignId,
    'artwork.json',
    JSON.stringify({ compact: VALID_JPEG }),
  );

  mockPrismaReadProp(t, 'adCampaign', {
    findFirst: async (args: { where: { id: string; authUserId: string } }) => {
      if (args.where.authUserId !== owner) return null;
      if (args.where.id === campaignId) {
        return { creative: { hasArtwork: true } };
      }
      if (args.where.id === textCampaignId) {
        return { creative: { hasArtwork: false } };
      }
      return null;
    },
  });

  assert.equal(await getLocalCampaignArtwork(owner, 'bad-id', 'compact'), null);
  assert.equal(
    await getLocalCampaignArtwork(owner, campaignId, 'invalid'),
    null,
  );
  assert.equal(
    await getLocalCampaignArtwork('other-user', campaignId, 'compact'),
    null,
  );
  assert.equal(
    await getLocalCampaignArtwork(owner, textCampaignId, 'compact'),
    null,
  );
  assert.equal(await getLocalCampaignArtwork(owner, campaignId, 'tall'), null);

  const bytes = await getLocalCampaignArtwork(owner, campaignId, 'compact');
  assert.ok(Buffer.isBuffer(bytes));
  assert.equal(bytes[0], 0xff);
  assert.equal(bytes[1], 0xd8);
});

test('GET /api/ad-campaigns/:id and artwork routes enforce auth, 404s, and private JPEG headers', async (t) => {
  withEnv(t, {
    NODE_ENV: 'development',
    HODIVO_LOCAL_AUTH: '1',
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  const owner = `route-owner-${randomUUID()}`;
  const campaignId = randomUUID();
  const ownerHash = createHash('sha256').update(owner).digest('hex');
  t.after(async () => {
    await rm(join(tmpdir(), 'hodivo-local-campaign-artwork', ownerHash), {
      recursive: true,
      force: true,
    });
  });

  await writeAdArtwork(
    'campaign',
    owner,
    campaignId,
    'artwork.json',
    JSON.stringify({ tall: VALID_JPEG }),
  );

  mockPrismaReadProp(t, 'adCampaign', {
    findFirst: async (args: { where: { id: string; authUserId: string } }) => {
      if (args.where.authUserId === owner && args.where.id === campaignId) {
        return {
          id: campaignId,
          draftId: randomUUID(),
          budgetPaise: 10000n,
          fundedPaise: 10000n,
          spentPaise: 0n,
          qualifiedViews: 4,
          qualifiedClicks: 1,
          razorpayOrderId: null,
          paymentOrder: null,
          creative: {
            format: 'image',
            headline: 'Route campaign',
            description: 'Preview me',
            businessName: 'Hodivo',
            destinationUrl: 'https://hodivo.app',
            sizes: ['tall'],
            hasArtwork: true,
          },
        };
      }
      return null;
    },
  });

  const origin = 'https://hodivo.app';
  const unauthApp = Fastify();
  t.after(() => unauthApp.close());
  registerAdCampaignRoutes(unauthApp, fakeCampaignAuth(null, origin));

  assert.equal(
    (
      await unauthApp.inject({
        method: 'GET',
        url: `/api/ad-campaigns/${campaignId}`,
      })
    ).statusCode,
    401,
  );
  assert.equal(
    (
      await unauthApp.inject({
        method: 'GET',
        url: `/api/ad-campaigns/${campaignId}/artwork/tall`,
      })
    ).statusCode,
    401,
  );

  const authApp = Fastify();
  t.after(() => authApp.close());
  registerAdCampaignRoutes(authApp, fakeCampaignAuth(owner, origin));

  assert.equal(
    (await authApp.inject({ method: 'GET', url: '/api/ad-campaigns/bad-id' }))
      .statusCode,
    404,
  );
  assert.equal(
    (
      await authApp.inject({
        method: 'GET',
        url: `/api/ad-campaigns/${randomUUID()}`,
      })
    ).statusCode,
    404,
  );

  const detailRes = await authApp.inject({
    method: 'GET',
    url: `/api/ad-campaigns/${campaignId}`,
  });
  assert.equal(detailRes.statusCode, 200);
  assert.equal(detailRes.headers['cache-control'], 'private, no-store');
  assert.equal(detailRes.json().headline, 'Route campaign');
  assert.deepEqual(detailRes.json().sizes, ['tall']);

  assert.equal(
    (
      await authApp.inject({
        method: 'GET',
        url: `/api/ad-campaigns/${campaignId}/artwork/bad`,
      })
    ).statusCode,
    404,
  );

  const artRes = await authApp.inject({
    method: 'GET',
    url: `/api/ad-campaigns/${campaignId}/artwork/tall`,
  });
  assert.equal(artRes.statusCode, 200);
  assert.equal(artRes.headers['content-type'], 'image/jpeg');
  assert.equal(artRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(artRes.headers['cache-control'], 'private, no-store');
  assert.equal(artRes.rawPayload[0], 0xff);
  assert.equal(artRes.rawPayload[1], 0xd8);
});

test('campaignSummary exposes deliveryState, pausedAt, and rejectedReason only when rejected, omitting internal fields', () => {
  const pausedAt = new Date('2026-12-24T09:00:00.000Z');
  const activeSummary = campaignSummary({
    id: randomUUID(),
    draftId: randomUUID(),
    creative: { headline: 'Active ad' },
    budgetPaise: 10000n,
    fundedPaise: 0n,
    spentPaise: 0n,
    razorpayOrderId: null,
    paymentOrder: null,
    deliveryState: 'paused',
    pausedAt,
    rejectedReason: 'Should stay hidden unless rejected',
  });
  assert.equal(activeSummary.deliveryState, 'paused');
  assert.equal(activeSummary.pausedAt, pausedAt.toISOString());
  assert.equal(activeSummary.rejectedReason, null);
  assert.equal('rejectedAt' in activeSummary, false);
  assert.equal('deletedAt' in activeSummary, false);
  assert.equal('unspentOnDeletePaise' in activeSummary, false);

  const rejectedSummary = campaignSummary({
    id: randomUUID(),
    draftId: randomUUID(),
    creative: { headline: 'Rejected ad' },
    budgetPaise: 10000n,
    fundedPaise: 0n,
    spentPaise: 0n,
    razorpayOrderId: null,
    paymentOrder: null,
    deliveryState: 'rejected',
    pausedAt: null,
    rejectedReason: 'Disallowed landing page',
  });
  assert.equal(rejectedSummary.deliveryState, 'rejected');
  assert.equal(rejectedSummary.pausedAt, null);
  assert.equal(rejectedSummary.rejectedReason, 'Disallowed landing page');
});

test('listLocalCampaigns, getLocalCampaignDetail, and getLocalCampaignArtwork filter deletedAt: null', async (t) => {
  const owner = `owner-${randomUUID()}`;
  const campaignId = randomUUID();
  const calls: Array<{ method: string; where: Record<string, unknown> }> = [];

  mockPrismaReadProp(t, 'adCampaign', {
    findMany: async ({ where }: { where: Record<string, unknown> }) => {
      calls.push({ method: 'findMany', where });
      return [];
    },
    findFirst: async ({ where }: { where: Record<string, unknown> }) => {
      calls.push({ method: 'findFirst', where });
      return null;
    },
  });

  await listLocalCampaigns(owner);
  await getLocalCampaignDetail(owner, campaignId);
  await getLocalCampaignArtwork(owner, campaignId, 'tall');

  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.where.authUserId, owner);
    assert.equal(call.where.deletedAt, null);
  }
});

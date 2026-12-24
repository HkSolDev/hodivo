import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prisma } from '../src/db.js';
import {
  adArtworkDirectory,
  copyAdDraftArtworkToCampaign,
  readAdCampaignArtwork,
  readAdDraftArtwork,
  writeAdArtwork,
} from '../src/lib/ad-artwork.js';
import {
  parseCampaignRequest,
  saveLocalCampaign,
} from '../src/lib/ad-campaign.js';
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

function mockPrismaProp<K extends 'adCampaign' | 'adDraft' | '$transaction'>(
  t: test.TestContext,
  key: K,
  value: unknown,
) {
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
  const newRevision = randomUUID();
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
  const newerUpdatedAt = new Date('2026-12-24T10:00:05Z');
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
          findFirst: async () => ({
            creative: {
              format: 'image',
              headline: 'Test',
              artworkKey: newRevision,
            },
            updatedAt: newerUpdatedAt,
          }),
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

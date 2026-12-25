import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Fastify from 'fastify';
import { computeCoverCrop } from '../lib/advertise/ad-sizes.js';
import { prismaRead } from '../src/db.js';
import { writeAdArtwork } from '../src/lib/ad-artwork.js';
import { registerAdDeliveryMediaRoutes } from '../src/routes/ad-delivery-media.js';

const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9,
]);
const VALID_JPEG = `data:image/jpeg;base64,${JPEG_BYTES.toString('base64')}`;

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

function mockPrismaReadAdCampaign(t: test.TestContext, value: unknown) {
  const prevDesc = Object.getOwnPropertyDescriptor(prismaRead, 'adCampaign');
  Object.defineProperty(prismaRead, 'adCampaign', {
    value,
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (prevDesc) {
      Object.defineProperty(prismaRead, 'adCampaign', prevDesc);
    } else {
      Reflect.deleteProperty(prismaRead, 'adCampaign');
    }
  });
}

test('ad delivery media route returns 404 when feature flag is disabled', async (t) => {
  const campaignId = randomUUID();
  for (const flagValue of [undefined, '0']) {
    const app = Fastify();
    t.after(() => app.close());
    registerAdDeliveryMediaRoutes(
      app,
      flagValue === undefined ? {} : { HODIVO_DIRECT_ADS_ENABLED: flagValue },
    );

    const res = await app.inject({
      method: 'GET',
      url: `/api/ad-delivery/media/${campaignId}/compact`,
    });
    assert.equal(res.statusCode, 404);
    assert.equal(res.headers['cache-control'], 'no-store');
  }
});

test('ad delivery media route rejects invalid campaignId or size with 404', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  registerAdDeliveryMediaRoutes(app, { HODIVO_DIRECT_ADS_ENABLED: '1' });

  const badUuid = await app.inject({
    method: 'GET',
    url: '/api/ad-delivery/media/not-a-uuid/compact',
  });
  assert.equal(badUuid.statusCode, 404);
  assert.equal(badUuid.headers['cache-control'], 'no-store');

  const badSize = await app.inject({
    method: 'GET',
    url: `/api/ad-delivery/media/${randomUUID()}/huge`,
  });
  assert.equal(badSize.statusCode, 404);
  assert.equal(badSize.headers['cache-control'], 'no-store');
});

test('ad delivery media route returns 404 for inactive, unfunded, or unrequested sizes', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  const owner = `media-test-${randomUUID()}`;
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
    JSON.stringify({ compact: VALID_JPEG, wide: VALID_JPEG }),
  );

  let nextRow: unknown = null;
  let capturedWhere: unknown = null;
  mockPrismaReadAdCampaign(t, {
    findFirst: async (args: { where?: unknown }) => {
      capturedWhere = args.where;
      return nextRow;
    },
  });

  const app = Fastify();
  t.after(() => app.close());
  registerAdDeliveryMediaRoutes(app, { HODIVO_DIRECT_ADS_ENABLED: '1' });

  // Inactive / paused / rejected / deleted campaigns are filtered by query -> null
  nextRow = null;
  const missingRes = await app.inject({
    method: 'GET',
    url: `/api/ad-delivery/media/${campaignId}/compact`,
  });
  assert.equal(missingRes.statusCode, 404);
  assert.equal(missingRes.headers['cache-control'], 'no-store');
  assert.deepEqual(capturedWhere, {
    id: campaignId,
    deliveryState: 'active',
    deletedAt: null,
  });

  // Insufficient remaining balance (< VIEW_COST_PAISE)
  nextRow = {
    authUserId: owner,
    creative: { hasArtwork: true, sizes: ['compact'] },
    fundedPaise: 100n,
    spentPaise: 100n,
  };
  const unfundedRes = await app.inject({
    method: 'GET',
    url: `/api/ad-delivery/media/${campaignId}/compact`,
  });
  assert.equal(unfundedRes.statusCode, 404);
  assert.equal(unfundedRes.headers['cache-control'], 'no-store');

  // Requested size not in creative.sizes
  nextRow = {
    authUserId: owner,
    creative: { hasArtwork: true, sizes: ['compact'] },
    fundedPaise: 100n,
    spentPaise: 0n,
  };
  const wrongSizeRes = await app.inject({
    method: 'GET',
    url: `/api/ad-delivery/media/${campaignId}/wide`,
  });
  assert.equal(wrongSizeRes.statusCode, 404);
  assert.equal(wrongSizeRes.headers['cache-control'], 'no-store');
});

test('ad delivery media route serves active funded artwork with 60s cache and no immutable', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  const owner = `media-ok-${randomUUID()}`;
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
    JSON.stringify({ compact: VALID_JPEG }),
  );

  mockPrismaReadAdCampaign(t, {
    findFirst: async () => ({
      authUserId: owner,
      creative: { hasArtwork: true, sizes: ['compact'] },
      fundedPaise: 100n,
      spentPaise: 99n,
    }),
  });

  const app = Fastify();
  t.after(() => app.close());
  registerAdDeliveryMediaRoutes(app, { HODIVO_DIRECT_ADS_ENABLED: '1' });

  const res = await app.inject({
    method: 'GET',
    url: `/api/ad-delivery/media/${campaignId}/compact`,
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'image/jpeg');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['cache-control'], 'public, max-age=60');
  assert.equal(
    String(res.headers['cache-control']).includes('immutable'),
    false,
  );
  assert.deepEqual(res.rawPayload, JPEG_BYTES);
});

test('ad delivery media route falls back to available artwork variant when requested size is missing', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  const owner = `media-fallback-${randomUUID()}`;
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

  mockPrismaReadAdCampaign(t, {
    findFirst: async () => ({
      authUserId: owner,
      creative: { hasArtwork: true, sizes: ['tall', 'compact'] },
      fundedPaise: 100n,
      spentPaise: 0n,
    }),
  });

  const app = Fastify();
  t.after(() => app.close());
  registerAdDeliveryMediaRoutes(app, { HODIVO_DIRECT_ADS_ENABLED: '1' });

  const res = await app.inject({
    method: 'GET',
    url: `/api/ad-delivery/media/${campaignId}/compact`,
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'image/jpeg');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['cache-control'], 'public, max-age=60');
  assert.deepEqual(res.rawPayload, JPEG_BYTES);
});

test('ad delivery media route returns 404 when artwork.json is corrupt or invalid', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });

  const owner = `media-corrupt-${randomUUID()}`;
  const ownerHash = createHash('sha256').update(owner).digest('hex');
  t.after(async () => {
    await rm(join(tmpdir(), 'hodivo-local-campaign-artwork', ownerHash), {
      recursive: true,
      force: true,
    });
  });

  mockPrismaReadAdCampaign(t, {
    findFirst: async () => ({
      authUserId: owner,
      creative: { hasArtwork: true, sizes: ['tall', 'compact'] },
      fundedPaise: 100n,
      spentPaise: 0n,
    }),
  });

  const app = Fastify();
  t.after(() => app.close());
  registerAdDeliveryMediaRoutes(app, { HODIVO_DIRECT_ADS_ENABLED: '1' });

  for (const raw of ['{not json', '[]', JSON.stringify({ compact: 'bad' })]) {
    const campaignId = randomUUID();
    await writeAdArtwork('campaign', owner, campaignId, 'artwork.json', raw);
    const res = await app.inject({
      method: 'GET',
      url: `/api/ad-delivery/media/${campaignId}/compact`,
    });
    assert.equal(res.statusCode, 404);
    assert.equal(res.headers['cache-control'], 'no-store');
  }
});

test('computeCoverCrop returns centered cover coordinates for wide, tall, and exact ratios', () => {
  // Wide -> square (1200x600 into 384x384): crop width to 600, centered at sx=300
  assert.deepEqual(computeCoverCrop(1200, 600, 384, 384), {
    sx: 300,
    sy: 0,
    sw: 600,
    sh: 600,
  });

  // Tall -> wide (500x1000 into 600x240): target ratio 2.5, crop height to 200, centered at sy=400
  assert.deepEqual(computeCoverCrop(500, 1000, 600, 240), {
    sx: 0,
    sy: 400,
    sw: 500,
    sh: 200,
  });

  // Exact ratio match (1200x1000 into 600x500): full source frame
  assert.deepEqual(computeCoverCrop(1200, 1000, 600, 500), {
    sx: 0,
    sy: 0,
    sw: 1200,
    sh: 1000,
  });

  // Invalid dimensions fall back safely
  assert.deepEqual(computeCoverCrop(0, 500, 600, 500), {
    sx: 0,
    sy: 0,
    sw: 1,
    sh: 500,
  });
});

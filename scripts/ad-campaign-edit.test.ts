import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { prisma, prismaRead } from '../src/db.js';
import { adArtworkDirectory, writeAdArtwork } from '../src/lib/ad-artwork.js';
import {
  getAdminCampaignArtwork,
  getLocalCampaignArtwork,
  getPublicCampaignArtwork,
} from '../src/lib/ad-campaign.js';
import { issueAdDelivery } from '../src/lib/ad-delivery-ledger.js';
import { recordDirectAdEvent } from '../src/lib/ad-delivery-service.js';
import { registerAdDeliveryMediaRoutes } from '../src/routes/ad-delivery-media.js';
import { registerAdCampaignRoutes } from '../src/routes/ad-campaigns.js';
import { registerAdDraftRoutes } from '../src/routes/ad-drafts.js';

const jpeg = (byte: number) =>
  Buffer.from([0xff, 0xd8, 0xff, byte, 0xff, 0xd9]);
const artwork = (byte: number) =>
  JSON.stringify({
    tall: `data:image/jpeg;base64,${jpeg(byte).toString('base64')}`,
  });

test(
  'campaign creative edits preserve funding, ownership and artwork snapshots',
  {
    skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1',
  },
  async (t) => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    assert.equal(database.pathname, '/hodivo');
    assert.equal(
      prismaRead,
      prisma,
      'use the isolated local database for reads',
    );
    for (const [key, value] of Object.entries({
      NODE_ENV: 'development',
      HODIVO_LOCAL_AUTH: '1',
      AD_ARTWORK_R2_BUCKET: undefined,
      AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
      AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
      SYNC_REDIS_URL: undefined,
      JOBS_REDIS_URL: undefined,
    })) {
      const previous = process.env[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
      t.after(() => {
        if (previous === undefined) delete process.env[key];
        else process.env[key] = previous;
      });
    }
    const owner = randomUUID();
    const other = randomUUID();
    const origin = 'http://localhost:8080';
    const app = Fastify();
    const auth = {
      options: { baseURL: origin },
      api: {
        getSession: async ({ headers }: { headers: Headers }) => {
          const id = headers.get('x-fixture-user');
          return id
            ? {
                user: { id },
                session: { expiresAt: new Date(Date.now() + 60000) },
              }
            : null;
        },
      },
    } as unknown as AppAuth;
    registerAdCampaignRoutes(app, auth);
    registerAdDraftRoutes(app, auth);
    registerAdDeliveryMediaRoutes(app, { HODIVO_DIRECT_ADS_ENABLED: '1' });
    const post = (id: string, draftId: string, user = owner) =>
      app.inject({
        method: 'POST',
        url: `/api/ad-campaigns/${id}/creative`,
        headers: { origin, 'x-fixture-user': user },
        payload: { draftId },
      });
    const image = (id: string) =>
      app.inject({
        method: 'GET',
        url: `/api/ad-campaigns/${id}/artwork/tall`,
        headers: { 'x-fixture-user': owner },
      });
    const creative = {
      format: 'image',
      headline: 'Old',
      description: 'Old description',
      businessName: 'Old business',
      destinationUrl: 'https://example.test/old',
      sizes: ['tall'],
      hasArtwork: true,
    };
    const pausedAt = new Date('2026-01-01T00:00:00Z');
    const newCreative = {
      format: 'image',
      headline: 'New image',
      description: 'New description',
      businessName: 'New business',
      destinationUrl: 'https://example.test/new',
      sizes: ['tall'],
    };
    const draft = async (
      value: object,
      overrides: {
        submittedAt?: Date;
        artworkRemovedAt?: Date;
        updatedAt?: Date;
      } = {},
    ) => {
      const draftId = randomUUID();
      await prisma.adDraft.create({
        data: { authUserId: owner, draftId, creative: value, ...overrides },
      });
      return draftId;
    };
    try {
      await prisma.authUser.createMany({
        data: [owner, other].map((id) => ({
          id,
          name: 'Fixture',
          email: `${id}@example.invalid`,
        })),
      });
      const campaign = await prisma.adCampaign.create({
        data: {
          authUserId: owner,
          draftId: randomUUID(),
          creative,
          budgetPaise: 1000n,
          fundedPaise: 900n,
          spentPaise: 200n,
          qualifiedViews: 7,
          qualifiedClicks: 2,
          deliveryState: 'paused',
          pausedAt,
        },
      });
      const order = await prisma.adCampaignPaymentOrder.create({
        data: {
          campaignId: campaign.id,
          receipt: randomUUID(),
          amountPaise: 900n,
        },
      });
      const folder = adArtworkDirectory('campaign', owner, campaign.id);
      await writeAdArtwork(
        'campaign',
        owner,
        campaign.id,
        'artwork.json',
        artwork(0xe0),
      );
      assert.deepEqual((await image(campaign.id)).rawPayload, jpeg(0xe0));

      const textDraft = await draft({
        ...newCreative,
        format: 'text',
        headline: 'Text edit',
      });
      const textResult = await post(campaign.id, textDraft);
      assert.equal(textResult.statusCode, 200);
      assert.equal(textResult.json().headline, 'Text edit');
      assert.ok(
        (
          await prisma.adDraft.findUniqueOrThrow({
            where: {
              authUserId_draftId: { authUserId: owner, draftId: textDraft },
            },
          })
        ).submittedAt,
      );

      const revision = randomUUID();
      const imageDraft = await draft({ ...newCreative, artworkKey: revision });
      await writeAdArtwork('draft', owner, imageDraft, revision, artwork(0xe1));
      const result = await post(campaign.id, imageDraft);
      assert.equal(result.statusCode, 200);
      assert.equal(result.json().headline, newCreative.headline);
      assert.deepEqual((await image(campaign.id)).rawPayload, jpeg(0xe1));
      assert.equal(
        await readFile(join(folder, 'artwork.json'), 'utf8'),
        artwork(0xe0),
      );
      assert.ok((await readdir(folder)).length >= 2);
      const saved = await prisma.adCampaign.findUniqueOrThrow({
        where: { id: campaign.id },
      });
      assert.deepEqual(
        [
          saved.budgetPaise,
          saved.fundedPaise,
          saved.spentPaise,
          saved.qualifiedViews,
          saved.qualifiedClicks,
          saved.deliveryState,
          saved.pausedAt,
        ],
        [1000n, 900n, 200n, 7, 2, 'paused', pausedAt],
      );
      assert.deepEqual(
        await prisma.adCampaignPaymentOrder.findUniqueOrThrow({
          where: { id: order.id },
        }),
        order,
      );
      const savedCreative = saved.creative;
      assert.ok(
        savedCreative &&
          typeof savedCreative === 'object' &&
          !Array.isArray(savedCreative),
      );
      for (const [key, value] of Object.entries(newCreative))
        assert.deepEqual(Reflect.get(savedCreative, key), value);
      const outboxCount = await prisma.syncOutbox.count({
        where: { entityType: 'ADVERTISER', entityId: owner },
      });
      assert.ok(outboxCount > 0);
      assert.equal((await post(campaign.id, imageDraft)).statusCode, 200);
      assert.deepEqual(
        await prisma.adCampaign.findUniqueOrThrow({
          where: { id: campaign.id },
        }),
        saved,
      );
      assert.equal(
        await prisma.syncOutbox.count({
          where: { entityType: 'ADVERTISER', entityId: owner },
        }),
        outboxCount,
      );

      const valid = await draft({ ...newCreative, format: 'text' });
      assert.equal((await post(campaign.id, valid, other)).statusCode, 404);
      assert.equal((await post(randomUUID(), valid)).statusCode, 404);
      await prisma.adCampaign.update({
        where: { id: campaign.id },
        data: { deletedAt: new Date() },
      });
      assert.equal((await post(campaign.id, valid)).statusCode, 404);
      await prisma.adCampaign.update({
        where: { id: campaign.id },
        data: {
          deletedAt: null,
          deliveryState: 'rejected',
          rejectedAt: new Date(),
        },
      });
      assert.equal((await post(campaign.id, valid)).statusCode, 409);
      await prisma.adCampaign.update({
        where: { id: campaign.id },
        data: { deliveryState: 'paused', rejectedAt: null },
      });
      for (const unavailable of [
        randomUUID(),
        await draft(newCreative, { submittedAt: new Date() }),
        await draft(newCreative, { artworkRemovedAt: new Date() }),
        await draft(newCreative, { updatedAt: new Date('2020-01-01') }),
        await draft(newCreative),
      ]) {
        assert.equal((await post(campaign.id, unavailable)).statusCode, 404);
      }
      const missingRevision = randomUUID();
      const broken = await draft({
        ...newCreative,
        artworkKey: missingRevision,
      });
      assert.equal((await post(campaign.id, broken)).statusCode, 503);
      assert.deepEqual(
        (
          await prisma.adCampaign.findUniqueOrThrow({
            where: { id: campaign.id },
          })
        ).creative,
        savedCreative,
      );
      assert.deepEqual((await image(campaign.id)).rawPayload, jpeg(0xe1));

      const imageDraftOf = async (byte: number) => {
        const key = randomUUID();
        const id = await draft({ ...newCreative, artworkKey: key });
        await writeAdArtwork('draft', owner, id, key, artwork(byte));
        return id;
      };
      const files = await readdir(folder);

      // A draft saved again while its image is copied is refused.
      const changing = await imageDraftOf(0xe2);
      let pending: ReturnType<typeof post> | undefined;
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "AdCampaign" WHERE "id" = ${campaign.id}::uuid FOR UPDATE`;
        pending = post(campaign.id, changing);
        void pending.then(() => {});
        while ((await readdir(folder)).length === files.length)
          await setTimeout(10);
        await prisma.adDraft.update({
          where: {
            authUserId_draftId: { authUserId: owner, draftId: changing },
          },
          data: { creative: { ...newCreative, format: 'text' } },
        });
      });
      assert.equal((await pending)?.statusCode, 404);
      assert.deepEqual(await readdir(folder), files);

      // Two identical requests both succeed and keep one new file.
      const twin = await imageDraftOf(0xe3);
      const twins = await Promise.all([
        post(campaign.id, twin),
        post(campaign.id, twin),
      ]);
      assert.deepEqual(
        twins.map(({ statusCode }) => statusCode),
        [200, 200],
      );
      assert.equal((await readdir(folder)).length, files.length + 1);

      // A late retry of the older edit does not bring the older ad back.
      assert.equal((await post(campaign.id, imageDraft)).statusCode, 200);
      await prisma.adCampaign.update({
        where: { id: campaign.id },
        data: { deliveryState: 'active', pausedAt: null },
      });
      for (const bytes of [
        (await image(campaign.id)).rawPayload,
        await getAdminCampaignArtwork(campaign.id, 'tall'),
        await getPublicCampaignArtwork(campaign.id, 'tall'),
      ])
        assert.deepEqual(bytes, jpeg(0xe3));

      // A visitor who saw the old ad goes where that ad pointed.
      const inAMinute = new Date(Date.now() + 60_000);
      for (const [shown, expected] of [
        ['https://example.test/shown', 'https://example.test/shown'],
        [undefined, newCreative.destinationUrl],
      ]) {
        const issued = await issueAdDelivery(
          campaign.id,
          'sidebar',
          inAMinute,
          { destinationUrl: shown },
        );
        assert.ok(issued);
        assert.equal(
          (await recordDirectAdEvent(issued.id, 'click'))?.destination,
          expected,
        );
      }

      // An image URL keeps its own image after later edits, even to a text ad.
      const twinRevision = (
        await app.inject({
          method: 'GET',
          url: `/api/ad-campaigns/${campaign.id}`,
          headers: { 'x-fixture-user': owner },
        })
      ).json().artworkRevision;
      const backToText = await draft({ ...newCreative, format: 'text' });
      assert.equal((await post(campaign.id, backToText)).statusCode, 200);
      const media = async (revision: string) => {
        const url = `/api/ad-delivery/media/${campaign.id}/tall?v=${revision}`;
        return app.inject({ method: 'GET', url });
      };
      for (const [revision, byte] of [
        ['artwork.json', 0xe0],
        [twinRevision, 0xe3],
      ] as const) {
        // Visitors may load a replaced image only while an ad that showed it is open.
        assert.equal((await media(revision)).statusCode, 404);
        const shownThen = { artworkFile: revision };
        // Only a delivery from before the edit can show it; a new one is refused.
        assert.equal(
          await issueAdDelivery(campaign.id, 'sidebar', inAMinute, shownThen),
          null,
        );
        const shown = await prisma.adDelivery.create({
          data: {
            campaignId: campaign.id,
            placement: 'sidebar',
            expiresAt: inAMinute,
            ...shownThen,
          },
        });
        assert.deepEqual((await media(revision)).rawPayload, jpeg(byte));
        await prisma.adDelivery.update({
          where: { id: shown.id },
          data: { expiresAt: new Date(0) },
        });
        assert.equal((await media(revision)).statusCode, 404);
        for (const read of [
          getAdminCampaignArtwork(campaign.id, 'tall', revision),
          getLocalCampaignArtwork(owner, campaign.id, 'tall', revision),
        ])
          assert.deepEqual(await read, jpeg(byte));
      }
      assert.equal(
        await getLocalCampaignArtwork(other, campaign.id, 'tall', twinRevision),
        null,
      );
      for (const bad of [
        randomUUID(),
        '',
        '..%2Fartwork.json',
        `${twinRevision}&v=${twinRevision}`,
      ])
        assert.equal((await media(bad)).statusCode, 404);

      // A commit whose answer was lost may already be on the replica when a newer
      // edit replaces it, so its image must stay.
      const lost = await imageDraftOf(0xe4);
      const beforeLost = (await readdir(folder)).length;
      const transaction = prisma.$transaction.bind(prisma);
      Object.defineProperty(prisma, '$transaction', {
        configurable: true,
        value: async (run: Parameters<typeof transaction>[0]) => {
          await transaction(run);
          await prisma.adCampaign.update({
            where: { id: campaign.id },
            data: { creative: { ...newCreative, format: 'text' } },
          });
          throw new Error('connection lost after commit');
        },
      });
      try {
        assert.equal((await post(campaign.id, lost)).statusCode, 503);
      } finally {
        Reflect.deleteProperty(prisma, '$transaction');
      }
      assert.equal((await readdir(folder)).length, beforeLost + 1);

      // One draft feeds one ad, whether it is created or edited first.
      const create = (draftId: string) =>
        app.inject({
          method: 'POST',
          url: '/api/ad-campaigns',
          headers: { origin, 'x-fixture-user': owner },
          payload: { draftId, budgetPaise: 500 },
        });
      const textDraftOf = () => draft({ ...newCreative, format: 'text' });
      const createdFirst = await textDraftOf();
      const created = await create(createdFirst);
      assert.equal(created.statusCode, 200);
      assert.equal((await post(campaign.id, createdFirst)).statusCode, 404);
      assert.equal((await create(createdFirst)).json().id, created.json().id);
      const editedFirst = await textDraftOf();
      assert.equal((await post(campaign.id, editedFirst)).statusCode, 200);
      assert.equal((await create(editedFirst)).statusCode, 404);
      for (let round = 0; round < 10; round++) {
        const raced = await textDraftOf();
        const answers = await Promise.all([
          create(raced),
          post(campaign.id, raced),
        ]);
        assert.deepEqual(answers.map((a) => a.statusCode).sort(), [200, 404]);
      }

      // My ads lists submitted drafts as "in review"; an applied edit is live.
      const submitted = await draft(newCreative, { submittedAt: new Date() });
      const listed = (
        await app.inject({
          method: 'GET',
          url: '/api/ad-drafts',
          headers: { 'x-fixture-user': owner },
        })
      )
        .json()
        .map(({ draftId }: { draftId: string }) => draftId);
      assert.ok(listed.includes(submitted));
      assert.ok(!listed.includes(twin));
    } finally {
      await app.close();
      await prisma.syncOutbox.deleteMany({
        where: { entityType: 'ADVERTISER', entityId: owner },
      });
      await prisma.authUser.deleteMany({
        where: { id: { in: [owner, other] } },
      });
      await rm(join(adArtworkDirectory('draft', owner, randomUUID()), '..'), {
        recursive: true,
        force: true,
      });
      await rm(
        join(adArtworkDirectory('campaign', owner, randomUUID()), '..'),
        { recursive: true, force: true },
      );
      await prisma.$disconnect();
    }
  },
);

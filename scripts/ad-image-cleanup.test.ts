import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { access, chmod, rm, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import type { PrismaClient } from '../generated/prisma/index.js';
import { prisma, prismaRead } from '../src/db.js';
import { adArtworkDirectory, writeAdArtwork } from '../src/lib/ad-artwork.js';
import { issueAdDelivery } from '../src/lib/ad-delivery-ledger.js';
import { registerAdDraftRoutes } from '../src/routes/ad-drafts.js';
import { resumeOwnedCampaign } from '../src/lib/ad-campaign-state.js';
import { registerAdCampaignRoutes } from '../src/routes/ad-campaigns.js';

const day = 24 * 60 * 60 * 1000;
const creative = {
  format: 'image',
  headline: 'Fixture',
  description: '',
  businessName: '',
  destinationUrl: 'https://example.test/',
  sizes: ['tall'],
  hasArtwork: true,
};
const image = JSON.stringify({
  tall: `data:image/jpeg;base64,${Buffer.from([255, 216, 255, 224, 255, 217]).toString('base64')}`,
});
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

test(
  'daily image cleanup preserves live artwork and retries safely',
  {
    skip: process.env.HODIVO_TEST_AD_IMAGE_CLEANUP !== '1',
  },
  async (t) => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    assert.equal(database.pathname, '/hodivo_ad_image_cleanup_test');
    assert.equal(prismaRead, prisma);
    for (const [key, value] of Object.entries({
      NODE_ENV: 'development',
      HODIVO_LOCAL_AUTH: '1',
      AD_ARTWORK_R2_BUCKET: undefined,
      AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
      AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
      SYNC_REDIS_URL: undefined,
      JOBS_REDIS_URL: undefined,
      HODIVO_AD_IMAGE_CLEANUP: undefined,
    })) {
      const previous = process.env[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
      t.after(() => {
        if (previous === undefined) delete process.env[key];
        else process.env[key] = previous;
      });
    }
    const { cleanupAdImages } = await import('../src/lib/ads/image-cleanup.js');
    const now = new Date();
    const ago = (days: number, offset = 0) =>
      new Date(now.getTime() - days * day + offset);
    const owners = [randomUUID(), randomUUID()];
    const origin = 'http://localhost:8080';
    const app = Fastify();
    const auth = {
      options: { baseURL: origin },
      api: {
        getSession: async () => ({
          user: { id: owners[0] },
          session: { expiresAt: new Date(Date.now() + day) },
        }),
      },
    } as unknown as AppAuth;
    registerAdCampaignRoutes(app, auth);
    registerAdDraftRoutes(app, auth);
    const post = (id: string, action: string, payload?: object) =>
      app.inject({
        method: 'POST',
        url: `/api/ad-campaigns/${id}/${action}`,
        headers: { origin },
        payload,
      });
    const path = (
      kind: 'draft' | 'campaign',
      owner: string,
      id: string,
      file: string,
    ) => join(adArtworkDirectory(kind, owner, id), file);
    const campaign = async (owner: string, state: string, date: Date) => {
      const row = await prisma.adCampaign.create({
        data: {
          authUserId: owner,
          draftId: randomUUID(),
          creative,
          budgetPaise: 1000n,
          fundedPaise: 1000n,
          // As in deleteOwnedCampaign; the database has no 'deleted' state.
          deliveryState: state === 'deleted' ? 'paused' : state,
          ...(state === 'paused'
            ? { pausedAt: date }
            : state === 'rejected'
              ? { rejectedAt: date }
              : { deletedAt: date }),
        },
      });
      await writeAdArtwork('campaign', owner, row.id, 'artwork.json', image);
      return row.id;
    };
    const draft = async (owner: string, updatedAt: Date) => {
      const id = randomUUID(),
        revision = randomUUID();
      await prisma.adDraft.create({
        data: {
          authUserId: owner,
          draftId: id,
          creative: { ...creative, artworkKey: revision },
          updatedAt,
        },
      });
      await writeAdArtwork('draft', owner, id, revision, image);
      await utimes(path('draft', owner, id, revision), updatedAt, updatedAt);
      return { id, revision };
    };
    try {
      await prisma.authUser.createMany({
        data: owners.map((id) => ({
          id,
          name: 'Fixture',
          email: `${id}@example.invalid`,
        })),
      });
      const oldDraft = await draft(owners[1], ago(7));
      const freshDraft = await draft(owners[0], ago(7, 1000));
      const expired = await Promise.all(
        ['paused', 'deleted', 'rejected'].map((state) =>
          campaign(owners[0], state, ago(10)),
        ),
      );
      const fresh = await Promise.all(
        ['paused', 'deleted', 'rejected'].map((state) =>
          campaign(owners[0], state, ago(10, 1000)),
        ),
      );
      const current = randomUUID(),
        stale = randomUUID(),
        recent = randomUUID(),
        open = randomUUID();
      const active = await campaign(owners[0], 'paused', now);
      await prisma.adCampaign.update({
        where: { id: active },
        data: {
          deliveryState: 'active',
          pausedAt: null,
          creative: { ...creative, artworkFile: current },
        },
      });
      for (const file of [current, stale, recent, open]) {
        await writeAdArtwork('campaign', owners[0], active, file, image);
        await utimes(
          path('campaign', owners[0], active, file),
          ago(1, file === recent ? 1000 : 0),
          ago(1, file === recent ? 1000 : 0),
        );
      }
      await prisma.adDelivery.create({
        data: {
          campaignId: active,
          placement: 'sidebar',
          artworkFile: open,
          expiresAt: new Date(now.getTime() + day),
        },
      });
      const run = () => cleanupAdImages({ now });
      for (const mode of [undefined, 'report']) {
        if (mode) process.env.HODIVO_AD_IMAGE_CLEANUP = mode;
        await run();
        assert.ok(
          await exists(
            path('draft', owners[1], oldDraft.id, oldDraft.revision),
          ),
        );
        assert.ok(
          await exists(path('campaign', owners[0], expired[0], 'artwork.json')),
        );
        assert.ok(await exists(path('campaign', owners[0], active, stale)));
        assert.ok(
          await prisma.adDraft.findUnique({
            where: {
              authUserId_draftId: {
                authUserId: owners[1],
                draftId: oldDraft.id,
              },
            },
          }),
        );
      }
      process.env.HODIVO_AD_IMAGE_CLEANUP = 'delete';
      await run();
      assert.equal(
        await exists(path('draft', owners[1], oldDraft.id, oldDraft.revision)),
        false,
      );
      assert.equal(
        await prisma.adDraft.findUnique({
          where: {
            authUserId_draftId: { authUserId: owners[1], draftId: oldDraft.id },
          },
        }),
        null,
      );
      assert.ok(
        await exists(
          path('draft', owners[0], freshDraft.id, freshDraft.revision),
        ),
      );
      for (const id of expired) {
        assert.equal(
          await exists(path('campaign', owners[0], id, 'artwork.json')),
          false,
        );
        const row = await prisma.adCampaign.findUniqueOrThrow({
          where: { id },
        });
        assert.ok(Reflect.get(row, 'artworkRemovedAt'));
      }
      for (const id of fresh)
        assert.ok(
          await exists(path('campaign', owners[0], id, 'artwork.json')),
        );
      assert.equal(
        await exists(path('campaign', owners[0], active, stale)),
        false,
      );
      for (const file of [current, recent, open])
        assert.ok(await exists(path('campaign', owners[0], active, file)));
      const refused = await post(expired[0], 'resume');
      assert.equal(refused.statusCode, 409);
      assert.match(refused.json().error, /image/i);
      const summary = await app.inject({
        method: 'GET',
        url: `/api/ad-campaigns/${expired[0]}`,
      });
      assert.ok(summary.json().artworkRemovedAt);
      const replacement = await draft(owners[0], now);
      assert.equal(
        (await post(expired[0], 'creative', { draftId: replacement.id }))
          .statusCode,
        200,
      );
      assert.equal(
        Reflect.get(
          await prisma.adCampaign.findUniqueOrThrow({
            where: { id: expired[0] },
          }),
          'artworkRemovedAt',
        ),
        null,
      );
      assert.equal((await post(expired[0], 'resume')).statusCode, 200);

      const raced = await campaign(owners[0], 'paused', ago(10));
      let pending: Promise<unknown> | undefined;
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "AdCampaign" WHERE "id" = ${raced}::uuid FOR UPDATE`;
        pending = run();
        await setTimeout(100);
        await tx.adCampaign.update({
          where: { id: raced },
          data: { deliveryState: 'active', pausedAt: null },
        });
      });
      await pending;
      assert.ok(
        await exists(path('campaign', owners[0], raced, 'artwork.json')),
      );

      const broken = await campaign(owners[0], 'paused', ago(10));
      const other = await campaign(owners[1], 'paused', ago(10));
      const directory = adArtworkDirectory('campaign', owners[0], broken);
      await chmod(directory, 0o500);
      try {
        await run();
      } finally {
        await chmod(directory, 0o700);
      }
      assert.ok(
        await exists(path('campaign', owners[0], broken, 'artwork.json')),
      );
      assert.equal(
        await exists(path('campaign', owners[1], other, 'artwork.json')),
        false,
      );
      await run();
      assert.equal(
        await exists(path('campaign', owners[0], broken, 'artwork.json')),
        false,
      );
      await run();
      assert.ok(await exists(path('campaign', owners[0], active, current)));

      // The real resume against the cleanup: the ad runs with its image, or it is
      // refused and the image is gone. Never an active ad without its image.
      const outcomes = { resumed: 0, refused: 0 };
      for (let delay = 0; delay < 40; delay += 1) {
        const id = await campaign(owners[0], 'paused', ago(10));
        const [resumed] = await Promise.all([
          setTimeout(delay).then(() => resumeOwnedCampaign(owners[0], id)),
          run(),
        ]);
        const row = await prisma.adCampaign.findUniqueOrThrow({
          where: { id },
        });
        const kept = await exists(
          path('campaign', owners[0], id, 'artwork.json'),
        );
        if (resumed.ok) {
          outcomes.resumed += 1;
          assert.deepEqual(
            [row.deliveryState, row.artworkRemovedAt, kept],
            ['active', null, true],
          );
        } else {
          outcomes.refused += 1;
          assert.equal(resumed.reason, 'image_removed');
          assert.equal(row.deliveryState, 'paused');
          assert.ok(row.artworkRemovedAt);
          assert.equal(kept, false);
        }
      }
      t.diagnostic(`resume against cleanup: ${JSON.stringify(outcomes)}`);

      // Records an edit of `campaignId` as the edit route does.
      const applied = async (campaignId: string, at: Date) => {
        const { id, revision } = await draft(owners[0], at);
        await prisma.adDraft.update({
          where: {
            authUserId_draftId: { authUserId: owners[0], draftId: id },
          },
          data: {
            submittedAt: at,
            updatedAt: at,
            creative: {
              ...creative,
              artworkKey: revision,
              appliedToCampaign: campaignId,
            },
          },
        });
        return { id, revision };
      };
      const oldFile = async (campaignId: string) => {
        const file = randomUUID();
        await writeAdArtwork('campaign', owners[0], campaignId, file, image);
        const target = path('campaign', owners[0], campaignId, file);
        await utimes(target, ago(20), ago(20));
        return target;
      };
      const hour = 60 * 60 * 1000;

      // An edit of a paused ad starts its 10 days again.
      const edited = await campaign(owners[0], 'paused', ago(20));
      await applied(edited, ago(10, hour));
      // A new file whose edit is still being saved survives a removal.
      const saving = await campaign(owners[0], 'paused', ago(20));
      const pendingFile = randomUUID();
      await writeAdArtwork('campaign', owners[0], saving, pendingFile, image);
      // An old file replaced less than a day ago stays, also under a text edit.
      const [justEdited, longEdited] = await Promise.all(
        [hour, -hour].map(async (offset) => {
          const id = await campaign(owners[0], 'paused', now);
          await prisma.adCampaign.update({
            where: { id },
            data: { creative: { ...creative, hasArtwork: false } },
          });
          await applied(id, ago(1, offset));
          return { id, replaced: await oldFile(id) };
        }),
      );
      // An applied draft loses its image and keeps its record.
      const appliedDraft = await applied(active, ago(7));
      await run();
      assert.ok(
        await exists(path('campaign', owners[0], edited, 'artwork.json')),
      );
      assert.equal(
        await exists(path('campaign', owners[0], saving, 'artwork.json')),
        false,
      );
      assert.ok(await exists(path('campaign', owners[0], saving, pendingFile)));
      assert.ok(await exists(justEdited.replaced));
      assert.equal(await exists(longEdited.replaced), false);
      assert.equal(
        await exists(
          path('draft', owners[0], appliedDraft.id, appliedDraft.revision),
        ),
        false,
      );
      assert.ok(
        await prisma.adDraft.findUnique({
          where: {
            authUserId_draftId: {
              authUserId: owners[0],
              draftId: appliedDraft.id,
            },
          },
        }),
      );

      // The replica answers as `change` makes it, like one that is behind.
      const replica = (change: (row: object) => object | null) =>
        ({
          adCampaign: {
            findMany: async (args: object) =>
              (await prisma.adCampaign.findMany(args)).flatMap(
                (row) => change(row) ?? [],
              ),
          },
        }) as unknown as PrismaClient;
      const first = (id: string) =>
        path('campaign', owners[0], id, 'artwork.json');

      // A stopped ad keeps its image while a page or the replica may still show it.
      const shownStill = await campaign(owners[0], 'paused', ago(20));
      const delivery = await prisma.adDelivery.create({
        data: {
          campaignId: shownStill,
          placement: 'sidebar',
          artworkFile: 'artwork.json',
          expiresAt: new Date(now.getTime() + hour),
        },
      });
      await run();
      assert.ok(await exists(first(shownStill)));
      await prisma.adDelivery.update({
        where: { id: delivery.id },
        data: { expiresAt: ago(1) },
      });
      for (const behind of [
        replica((row) => ({ ...row, deliveryState: 'active' })),
        replica(() => null),
        {
          adCampaign: {
            findMany: () => Promise.reject(new Error('replica down')),
          },
        } as unknown as PrismaClient,
      ]) {
        await cleanupAdImages({ now, replica: behind });
        assert.ok(await exists(first(shownStill)));
        assert.equal(
          (
            await prisma.adCampaign.findUniqueOrThrow({
              where: { id: shownStill },
            })
          ).artworkRemovedAt,
          null,
        );
      }
      await run();
      assert.equal(await exists(first(shownStill)), false);

      // The first image goes too once an edit made the ad a text ad, but not while
      // the replica still shows it or has no answer.
      const toText = await campaign(owners[0], 'paused', now);
      await utimes(first(toText), ago(20), ago(20));
      await prisma.adCampaign.update({
        where: { id: toText },
        data: { creative: { ...creative, format: 'text', hasArtwork: false } },
      });
      await applied(toText, ago(2));
      for (const behind of [
        replica((row) => ({ ...row, creative })),
        replica(() => null),
      ]) {
        await cleanupAdImages({ now, replica: behind });
        assert.ok(await exists(first(toText)));
      }
      await run();
      assert.equal(await exists(first(toText)), false);

      // A placement read from an old replica cannot show a replaced image.
      const inAnHour = new Date(Date.now() + hour);
      const issue = (artworkFile: string) =>
        issueAdDelivery(active, 'sidebar', inAnHour, { artworkFile });
      for (const gone of [stale, 'artwork.json'])
        assert.equal(await issue(gone), null);
      assert.ok(await issue(current));
      await prisma.adCampaign.update({
        where: { id: active },
        data: { artworkRemovedAt: now },
      });
      assert.equal(await issue(current), null);
      await prisma.adCampaign.update({
        where: { id: active },
        data: { artworkRemovedAt: null },
      });

      // A failed deletion is retried however long ago the ad was marked.
      const longFailed = await campaign(owners[0], 'paused', ago(400));
      await prisma.adCampaign.update({
        where: { id: longFailed },
        data: { artworkRemovedAt: ago(390) },
      });
      await run();
      assert.equal(await exists(first(longFailed)), false);

      // The draft list and the job both clean one draft. The list request stalls
      // before it deletes, the job finishes, and the owner saves the draft again.
      const shared = await draft(owners[0], ago(8));
      const transaction = prisma.$transaction.bind(prisma);
      let recreated = '';
      let stalled = false;
      Object.defineProperty(prisma, '$transaction', {
        configurable: true,
        value: async (...args: Parameters<typeof transaction>) => {
          const result = await transaction(...args);
          if (stalled) return result;
          stalled = true;
          await run();
          assert.equal(
            await prisma.adDraft.count({ where: { draftId: shared.id } }),
            0,
          );
          recreated = randomUUID();
          await prisma.adDraft.create({
            data: {
              authUserId: owners[0],
              draftId: shared.id,
              creative: { ...creative, artworkKey: recreated },
            },
          });
          await writeAdArtwork('draft', owners[0], shared.id, recreated, image);
          return result;
        },
      });
      try {
        await app.inject({ method: 'GET', url: '/api/ad-drafts' });
      } finally {
        Reflect.deleteProperty(prisma, '$transaction');
      }
      assert.ok(recreated);
      assert.ok(await exists(path('draft', owners[0], shared.id, recreated)));

      // Two first saves of one draft uploaded; the first was saved and deleted by its
      // owner, the second is still to be saved. Neither cleaner may take its image.
      const deleted = await draft(owners[0], new Date(0));
      const late = randomUUID();
      const lateFile = path('draft', owners[0], deleted.id, late);
      await writeAdArtwork('draft', owners[0], deleted.id, late, image);
      const deletedRow = {
        where: { authUserId: owners[0], draftId: deleted.id },
      };
      for (const clean of [
        run,
        () => app.inject({ method: 'GET', url: '/api/ad-drafts' }),
      ]) {
        await clean();
        assert.ok(await exists(lateFile));
        assert.equal(await prisma.adDraft.count(deletedRow), 1);
      }
      // Once the upload is old, the record and every file go.
      await utimes(lateFile, ago(1), ago(1));
      await run();
      assert.equal(await exists(lateFile), false);
      assert.equal(await prisma.adDraft.count(deletedRow), 0);

      // Owners who share a draft ID across a batch border are all cleaned.
      const crowd = Array.from({ length: 101 }, () => randomUUID());
      const sharedId = randomUUID();
      await prisma.authUser.createMany({
        data: crowd.map((id) => ({
          id,
          name: 'Fixture',
          email: `${id}@example.invalid`,
        })),
      });
      try {
        await prisma.adDraft.createMany({
          data: crowd.map((authUserId) => ({
            authUserId,
            draftId: sharedId,
            creative: { format: 'text' },
            updatedAt: ago(8),
          })),
        });
        await run();
        assert.equal(
          await prisma.adDraft.count({ where: { draftId: sharedId } }),
          0,
        );
      } finally {
        await prisma.syncOutbox.deleteMany({
          where: { entityId: { in: crowd } },
        });
        await prisma.authUser.deleteMany({ where: { id: { in: crowd } } });
      }

      // Production without storage settings must stop, not mark ads as removed.
      process.env.NODE_ENV = 'production';
      try {
        await assert.rejects(run(), /storage/);
      } finally {
        process.env.NODE_ENV = 'development';
      }
    } finally {
      await app.close();
      await prisma.syncOutbox.deleteMany({
        where: { entityType: 'ADVERTISER', entityId: { in: owners } },
      });
      await prisma.authUser.deleteMany({ where: { id: { in: owners } } });
      for (const owner of owners)
        for (const kind of ['draft', 'campaign'] as const)
          await rm(join(adArtworkDirectory(kind, owner, randomUUID()), '..'), {
            recursive: true,
            force: true,
          });
      await prisma.$disconnect();
    }
  },
);

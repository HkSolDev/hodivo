import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { prisma, prismaRead } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { syncAdvertiser } from '../src/lib/ad-replica.js';
import {
  issueAdDelivery,
  recordAdDeliveryEvent,
} from '../src/lib/ad-delivery-ledger.js';

test('invalid or expired delivery inputs do not reach the database', async () => {
  assert.equal(await issueAdDelivery('invalid', 'home', new Date(0)), null);
  assert.equal(await recordAdDeliveryEvent('invalid', 'view', 'invalid'), null);
});

test(
  'concurrent delivery events debit once and commit advertiser sync with counters',
  { skip: process.env.HODIVO_TEST_AD_DELIVERY_LEDGER !== '1' },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal(url.port, '55432');
    assert.equal(url.pathname, '/hodivo');
    const replicaUrl = new URL(process.env.SLAVE_DATABASE_URL ?? '');
    assert.equal(replicaUrl.hostname, '127.0.0.1');
    assert.equal(replicaUrl.port, '55433');
    assert.equal(replicaUrl.pathname, '/hodivo');
    assert.ok(!process.env.SYNC_REDIS_URL && !process.env.JOBS_REDIS_URL);

    const authUserId = randomUUID();
    await prisma.authUser.create({
      data: {
        id: authUserId,
        name: 'Delivery ledger fixture',
        email: authUserId + '@example.test',
      },
    });
    t.after(async () => {
      await prisma.syncOutbox.deleteMany({ where: { entityId: authUserId } });
      await prisma.authUser.delete({ where: { id: authUserId } });
      await prismaRead.authUser.deleteMany({ where: { id: authUserId } });
      await prisma.$disconnect();
      await prismaRead.$disconnect();
    });

    const campaign = await prisma.adCampaign.create({
      data: {
        authUserId,
        draftId: randomUUID(),
        creative: {
          format: 'text',
          headline: 'Local ad fixture',
          destinationUrl: 'https://example.test/',
          description: '',
          businessName: 'Fixture',
          sizes: ['compact'],
        },
        budgetPaise: 100n,
        fundedPaise: 100n,
      },
    });
    const expiresAt = new Date(Date.now() + 60_000);
    const otherCampaign = await prisma.adCampaign.create({
      data: {
        authUserId,
        draftId: randomUUID(),
        creative: { format: 'text' },
        budgetPaise: 100n,
        fundedPaise: 100n,
      },
    });
    const delivery = await issueAdDelivery(campaign.id, 'home', expiresAt);
    assert.ok(delivery);
    assert.equal(
      await recordAdDeliveryEvent(delivery.id, 'click', randomUUID()),
      null,
    );
    assert.equal(
      await recordAdDeliveryEvent(delivery.id, 'view', otherCampaign.id),
      null,
    );
    assert.equal(
      await recordAdDeliveryEvent(delivery.id, 'click', otherCampaign.id),
      null,
    );

    const [view, click, duplicate] = await Promise.all([
      recordAdDeliveryEvent(delivery.id, 'view', campaign.id),
      recordAdDeliveryEvent(delivery.id, 'click', campaign.id),
      recordAdDeliveryEvent(delivery.id, 'click', campaign.id),
    ]);
    assert.equal(view?.outcome, 'counted');
    assert.deepEqual([click?.outcome, duplicate?.outcome].sort(), [
      'counted',
      'duplicate',
    ]);
    const updated = await prisma.adCampaign.findUniqueOrThrow({
      where: { id: campaign.id },
    });
    assert.equal(updated.spentPaise, 50n);
    assert.equal(updated.qualifiedViews, 1);
    assert.equal(updated.qualifiedClicks, 1);
    assert.equal(
      await prisma.syncOutbox.count({ where: { entityId: authUserId } }),
      2,
    );

    const otherSlots = await Promise.all([
      issueAdDelivery(campaign.id, 'home-result', expiresAt),
      issueAdDelivery(campaign.id, 'home-admit-card', expiresAt),
    ]);
    for (const slot of otherSlots) {
      assert.ok(slot);
      assert.notEqual(slot.id, delivery.id);
      assert.equal(
        (await recordAdDeliveryEvent(slot.id, 'view', campaign.id))?.outcome,
        'counted',
      );
    }
    const threeSlots = await prisma.adCampaign.findUniqueOrThrow({
      where: { id: campaign.id },
    });
    assert.equal(threeSlots.qualifiedViews, 3);
    assert.equal(threeSlots.qualifiedClicks, 1);
    assert.equal(threeSlots.spentPaise, 52n);
    assert.equal(
      (
        await prisma.adCampaign.findUniqueOrThrow({
          where: { id: otherCampaign.id },
        })
      ).spentPaise,
      0n,
    );

    await syncAdvertiser(authUserId);
    const origin = 'http://localhost:8080';
    const app = buildApp(undefined, {
      NODE_ENV: 'development',
      SITE_URL: origin,
      HODIVO_AD_DELIVERY_PILOT_CAMPAIGN_ID: campaign.id,
    });
    t.after(() => app.close());
    t.mock.method(Math, 'random', () => 0.5);
    const headers = { origin };
    const issued = await app.inject({
      method: 'POST',
      url: '/api/ad-delivery/placements',
      headers,
      payload: { placement: 'home-job' },
    });
    assert.equal(issued.statusCode, 200, issued.body);
    const id = issued.json().deliveryId;
    const batch = await app.inject({
      method: 'POST',
      url: '/api/ad-delivery/views',
      headers,
      payload: { ids: [id] },
    });
    assert.deepEqual(batch.json(), { results: [{ id, status: 'counted' }] });
    await syncAdvertiser(authUserId);
    const synced = await prismaRead.adCampaign.findUniqueOrThrow({
      where: { id: campaign.id },
    });
    assert.equal(synced.qualifiedViews, 4);
    assert.equal(synced.spentPaise, 53n);
  },
);

function mockPrismaTransaction(
  t: test.TestContext,
  impl: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown>,
) {
  const prevDesc = Object.getOwnPropertyDescriptor(prisma, '$transaction');
  Object.defineProperty(prisma, '$transaction', {
    value: impl,
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (prevDesc) {
      Object.defineProperty(prisma, '$transaction', prevDesc);
    } else {
      Reflect.deleteProperty(prisma, '$transaction');
    }
  });
}

test('issueAdDelivery locks only active, non-deleted campaigns', async (t) => {
  const campaignId = randomUUID();
  let capturedSql = '';
  mockPrismaTransaction(t, async (fn) =>
    fn({
      $queryRaw: async (strings: TemplateStringsArray) => {
        capturedSql = strings.join('?');
        return [];
      },
      adDelivery: {
        create: async () => {
          assert.fail('must not create delivery when campaign is not active');
        },
      },
    }),
  );

  const res = await issueAdDelivery(
    campaignId,
    'home-job',
    new Date(Date.now() + 60_000),
  );
  assert.equal(res, null);
  assert.match(capturedSql, /"deliveryState"\s*=\s*'active'/);
  assert.match(capturedSql, /"deletedAt"\s+IS\s+NULL/);
});

test('recordAdDeliveryEvent resolves campaignId when omitted and rejects paused/rejected/deleted campaigns without debiting', async (t) => {
  const deliveryId = randomUUID();
  const campaignId = randomUUID();
  const authUserId = randomUUID();

  for (const state of [
    { deliveryState: 'paused', deletedAt: null, expectedState: 'paused' },
    { deliveryState: 'rejected', deletedAt: null, expectedState: 'rejected' },
    {
      deliveryState: 'active',
      deletedAt: new Date(),
      expectedState: 'deleted',
    },
  ]) {
    let lookupCalled = false;
    let mutations = 0;
    mockPrismaTransaction(t, async (fn) =>
      fn({
        adDelivery: {
          findUnique: async () => {
            lookupCalled = true;
            return { campaignId };
          },
          findFirst: async () => ({
            id: deliveryId,
            campaignId,
            placement: 'home-job',
            expiresAt: new Date(Date.now() + 60_000),
            viewedAt: null,
            clickedAt: null,
          }),
          update: async () => {
            mutations++;
          },
        },
        adCampaign: {
          update: async () => {
            mutations++;
          },
        },
        syncOutbox: {
          create: async () => {
            mutations++;
          },
        },
        $queryRaw: async () => [
          {
            authUserId,
            fundedPaise: 1000n,
            spentPaise: 0n,
            deliveryState: state.deliveryState,
            deletedAt: state.deletedAt,
          },
        ],
      }),
    );

    const outcome = await recordAdDeliveryEvent(deliveryId, 'view');
    assert.equal(lookupCalled, true);
    assert.equal(mutations, 0);
    assert.deepEqual(outcome, {
      outcome: 'rejected',
      chargePaise: 0n,
      campaignId,
      placement: 'home-job',
      deliveryState: state.expectedState,
    });
  }
});

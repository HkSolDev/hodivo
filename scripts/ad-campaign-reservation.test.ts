import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { prisma } from '../src/db.js';
import { reserveCampaignOrder } from '../src/lib/ad-campaign-reservation.js';
import { saveLocalCampaign } from '../src/lib/ad-campaign.js';

test(
  'concurrent checkout requests share one claim and freeze the winning budget',
  {
    skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1',
  },
  async () => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    assert.equal(database.pathname, '/hodivo');

    const authUserId = randomUUID();
    const draftId = randomUUID();
    try {
      await prisma.authUser.create({
        data: {
          id: authUserId,
          name: 'Reservation fixture',
          email: `${authUserId}@example.invalid`,
        },
      });
      const campaign = await prisma.adCampaign.create({
        data: { authUserId, draftId, budgetPaise: 100n, creative: {} },
      });

      assert.equal(await reserveCampaignOrder(randomUUID(), campaign.id), null);
      const [first, second] = await Promise.all([
        reserveCampaignOrder(authUserId, campaign.id),
        reserveCampaignOrder(authUserId, campaign.id),
        saveLocalCampaign(authUserId, { draftId, budgetPaise: 125 }),
      ]);
      assert.ok(first && second);
      assert.equal(first.order.id, second.order.id);
      assert.equal(first.order.receipt, first.order.id);
      assert.equal(Number(first.created) + Number(second.created), 1);
      assert.equal(
        await prisma.adCampaignPaymentOrder.count({
          where: { campaignId: campaign.id },
        }),
        1,
      );

      // The concurrent edit may win first; any edit after reservation must lose.
      const later = await saveLocalCampaign(authUserId, {
        draftId,
        budgetPaise: 150,
      });
      assert.equal(later?.budgetPaise, Number(first.order.amountPaise));
      assert.ok(
        first.order.amountPaise === 100n || first.order.amountPaise === 125n,
      );
    } finally {
      await prisma.authUser.deleteMany({ where: { id: authUserId } });
      await prisma.$disconnect();
    }
  },
);

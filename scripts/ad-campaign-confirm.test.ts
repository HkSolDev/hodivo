import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { prisma } from '../src/db.js';
import { registerAdCampaignRoutes } from '../src/routes/ad-campaigns.js';

test(
  'confirms owner-scoped Razorpay attempts without funding',
  {
    skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1',
  },
  async (context) => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    assert.equal(database.pathname, '/hodivo');
    process.env.HODIVO_RAZORPAY_TEST_KEY_ID = 'rzp_test_fixture';
    process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = 'fixture-secret';
    const owner = randomUUID();
    const origin = 'http://localhost:8080';
    const app = Fastify();
    registerAdCampaignRoutes(app, {
      options: { baseURL: origin },
      api: {
        getSession: async ({ headers }: { headers: Headers }) => {
          const id = headers.get('x-fixture-user');
          return id
            ? {
                user: { id },
                session: { expiresAt: new Date(Date.now() + 60_000) },
              }
            : null;
        },
      },
    } as unknown as AppAuth);

    let timeout = false;
    let collectionCount = 1;
    let duplicate: typeof payment | undefined;
    let providerCalls = 0;
    const orderId = 'order_' + randomUUID().replaceAll('-', '');
    const payment = {
      id: 'pay_fixture',
      order_id: orderId,
      amount: 100,
      currency: 'INR',
      status: 'captured',
      amount_refunded: 0,
    };
    let candidate = { ...payment };
    context.mock.method(globalThis, 'fetch', async (input: string) => {
      providerCalls++;
      const path = new URL(input).pathname;
      if (timeout) throw new Error('Synthetic provider timeout');
      if (path === '/v1/payments/pay_fixture') return Response.json(candidate);
      assert.equal(path, `/v1/orders/${orderId}/payments`);
      return Response.json({
        count: collectionCount,
        items: duplicate ? [candidate, duplicate] : [candidate],
      });
    });

    await prisma.authUser.create({
      data: {
        id: owner,
        name: 'Stage 5 fixture',
        email: `${owner}@example.invalid`,
      },
    });
    try {
      const campaign = await prisma.adCampaign.create({
        data: {
          authUserId: owner,
          draftId: randomUUID(),
          budgetPaise: 125n,
          creative: {},
          razorpayOrderId: orderId,
        },
      });
      const legacyOnly = await app.inject({
        method: 'POST',
        url: `/api/ad-campaigns/${campaign.id}/checkout`,
        headers: { origin, 'x-fixture-user': owner },
      });
      assert.equal(legacyOnly.statusCode, 404);
      assert.equal(providerCalls, 0);
      const order = await prisma.adCampaignPaymentOrder.create({
        data: {
          campaignId: campaign.id,
          receipt: randomUUID(),
          amountPaise: 100n,
          providerOrderId: orderId,
        },
      });
      const callback = {
        razorpay_payment_id: payment.id,
        razorpay_order_id: orderId,
        razorpay_signature: createHmac('sha256', 'fixture-secret')
          .update(`${orderId}|${payment.id}`)
          .digest('hex'),
      };
      const confirm = (
        payload?: object,
        user: string = owner,
        requestOrigin = origin,
      ) =>
        app.inject({
          method: 'POST',
          url: `/api/ad-campaigns/${campaign.id}/confirm`,
          payload,
          headers: { origin: requestOrigin, 'x-fixture-user': user },
        });
      const attempts = () =>
        prisma.adCampaignPaymentAttempt.findMany({
          where: { orderId: order.id },
        });
      const outbox = () =>
        prisma.syncOutbox.count({
          where: { entityId: { in: [owner, campaign.id, order.id] } },
        });
      assert.equal(await outbox(), 0);
      assert.equal((await confirm(callback, '')).statusCode, 401);
      assert.equal((await confirm(callback, randomUUID())).statusCode, 404);
      assert.equal(
        (await confirm(callback, owner, 'http://localhost:8888')).statusCode,
        403,
      );
      assert.equal(
        (await confirm({ ...callback, razorpay_signature: '0'.repeat(64) }))
          .statusCode,
        400,
      );
      assert.equal(providerCalls, 0);

      for (const mismatch of [
        { id: 'pay_wrong' },
        { order_id: 'order_wrong' },
        { amount: 101 },
        { currency: 'USD' },
      ]) {
        candidate = { ...payment, ...mismatch };
        assert.equal((await confirm(callback)).statusCode, 400);
      }
      assert.deepEqual(await attempts(), []);
      for (const status of ['authorized', 'failed', 'captured']) {
        candidate = { ...payment, status };
        if (status === 'failed') {
          candidate.id = 'pay_failed';
          assert.equal((await confirm()).statusCode, 200);
        } else {
          for (const response of await Promise.all([
            confirm(callback),
            confirm(callback),
          ])) {
            assert.equal(response.statusCode, 200);
          }
        }
        assert.ok(
          (await attempts()).some(
            (attempt) => attempt.providerStatus === status,
          ),
        );
      }
      assert.equal((await attempts()).length, 2);
      candidate = { ...payment, status: 'authorized' };
      assert.equal((await confirm(callback)).statusCode, 200);
      assert.equal(
        (await attempts()).find(
          (attempt) => attempt.providerPaymentId === payment.id,
        )?.providerStatus,
        'captured',
      );
      assert.deepEqual((await confirm(callback)).json(), { state: 'pending' });
      candidate = { ...payment, amount_refunded: 1 };
      assert.deepEqual((await confirm()).json(), { state: 'awaiting' });
      candidate = { ...payment };
      collectionCount = 2;
      assert.equal((await confirm()).statusCode, 503);
      collectionCount = 1;
      timeout = true;
      assert.equal((await confirm(callback)).statusCode, 503);
      timeout = false;
      candidate = { ...payment, id: 'pay_recovered' };
      duplicate = { ...candidate, amount_refunded: 1 };
      collectionCount = 2;
      assert.equal((await confirm()).statusCode, 503);
      assert.equal((await attempts()).length, 2);
      duplicate = undefined;
      collectionCount = 1;
      assert.deepEqual((await confirm()).json(), { state: 'captured' });
      const recorded = await attempts();
      assert.equal(recorded.length, 3);
      assert.ok(recorded.every(({ amountPaise }) => amountPaise === 100n));
      const saved = await prisma.adCampaign.findUniqueOrThrow({
        where: { id: campaign.id },
      });
      assert.equal(saved.fundedPaise, 0n);
      assert.equal(saved.spentPaise, 0n);
      assert.equal(saved.razorpayPaymentId, null);
      assert.equal(await outbox(), 0);
    } finally {
      await app.close();
      await prisma.authUser.delete({ where: { id: owner } });
      await prisma.$disconnect();
    }
  },
);

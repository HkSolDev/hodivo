import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac, randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { prisma } from '../src/db.js';
import { registerAdCampaignRoutes } from '../src/routes/ad-campaigns.js';
import { registerRazorpayLiveWebhook } from '../src/routes/razorpay-test-webhook.js';
import { razorpayLivePilot } from '../src/lib/razorpay-test.js';

test('live Razorpay is restricted to explicitly configured production pilots', () => {
  const env = {
    NODE_ENV: 'production',
    HODIVO_RAZORPAY_LIVE_PILOT_USER_IDS: 'owner-a,owner-b',
    HODIVO_RAZORPAY_LIVE_KEY_ID: 'rzp_live_fixture',
    HODIVO_RAZORPAY_LIVE_KEY_SECRET: 'fixture-key-secret',
    HODIVO_RAZORPAY_LIVE_WEBHOOK_SECRET: 'fixture-webhook-secret',
  };
  assert.equal(razorpayLivePilot({ ...env, NODE_ENV: 'development' }), null);
  assert.equal(
    razorpayLivePilot({
      ...env,
      HODIVO_RAZORPAY_LIVE_KEY_ID: 'rzp_test_fixture',
    }),
    null,
  );
  assert.equal(
    razorpayLivePilot({ ...env, HODIVO_RAZORPAY_LIVE_WEBHOOK_SECRET: '' }),
    null,
  );
  assert.equal(
    razorpayLivePilot({
      ...env,
      HODIVO_RAZORPAY_LIVE_PILOT_USER_IDS: 'owner-a,owner-b,owner-c',
    }),
    null,
  );
  const pilot = razorpayLivePilot(env);
  assert.ok(pilot);
  assert.equal(pilot.userIds.has('owner-a'), true);
  assert.equal(pilot.userIds.has('other-owner'), false);
  assert.equal(pilot.checkoutEnabled, false);
  assert.equal(
    razorpayLivePilot({
      ...env,
      HODIVO_RAZORPAY_LIVE_PILOT_CHECKOUT_ENABLED: '1',
    })?.checkoutEnabled,
    true,
  );
});

test('live gateway validates capture evidence before returning a payment', async (context) => {
  const pilot = razorpayLivePilot({
    NODE_ENV: 'production',
    HODIVO_RAZORPAY_LIVE_PILOT_USER_IDS: 'owner-a',
    HODIVO_RAZORPAY_LIVE_KEY_ID: 'rzp_live_fixture',
    HODIVO_RAZORPAY_LIVE_KEY_SECRET: 'fixture-key-secret',
    HODIVO_RAZORPAY_LIVE_WEBHOOK_SECRET: 'fixture-webhook-secret',
  });
  assert.ok(pilot);
  const payment = {
    id: 'pay_fixture',
    order_id: 'order_fixture',
    amount: 100,
    currency: 'INR',
    status: 'captured',
    amount_refunded: 0,
  };
  let evidence: object = payment;
  context.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://api.razorpay.com/v1/payments/pay_fixture');
    return Response.json(evidence);
  });
  const verify = () =>
    pilot.gateway.fetchWebhookPayment('order_fixture', 100, 'pay_fixture');
  for (const mismatch of [
    { order_id: 'order_unrelated' },
    { amount: 1 },
    { currency: 'USD' },
    { amount_refunded: 1 },
  ]) {
    evidence = { ...payment, ...mismatch };
    assert.equal(await verify(), null);
  }
  evidence = payment;
  assert.deepEqual(await verify(), { id: 'pay_fixture', status: 'captured' });
});

test(
  'live pilot drains signed captures while checkout is off, without using test orders',
  { skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1' },
  async (context) => {
    const db = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(db.hostname, '127.0.0.1');
    assert.ok(['55432', '56432'].includes(db.port));
    assert.equal(db.pathname, '/hodivo');
    const owner = randomUUID();
    const origin = 'http://localhost:8080';
    const webhookSecret = 'fixture-webhook-secret';
    const env = {
      NODE_ENV: 'production',
      HODIVO_RAZORPAY_LIVE_PILOT_USER_IDS: owner,
      HODIVO_RAZORPAY_LIVE_KEY_ID: 'rzp_live_fixture',
      HODIVO_RAZORPAY_LIVE_KEY_SECRET: 'fixture-key-secret',
      HODIVO_RAZORPAY_LIVE_WEBHOOK_SECRET: webhookSecret,
      HODIVO_RAZORPAY_LIVE_PILOT_CHECKOUT_ENABLED: '0',
    };
    for (const [key, value] of Object.entries(env)) {
      const old = process.env[key];
      process.env[key] = value;
      context.after(() => {
        if (old === undefined) delete process.env[key];
        else process.env[key] = old;
      });
    }

    const app = Fastify();
    context.after(() => app.close());
    registerRazorpayLiveWebhook(app);
    const auth = {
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
    } as unknown as AppAuth;
    registerAdCampaignRoutes(app, auth);

    await prisma.authUser.create({
      data: {
        id: owner,
        name: 'Pilot fixture',
        email: `${owner}@example.invalid`,
      },
    });
    context.after(async () => {
      await prisma.syncOutbox.deleteMany({ where: { entityId: owner } });
      await prisma.authUser.delete({ where: { id: owner } });
      await prisma.$disconnect();
    });
    async function fixture(mode: 'TEST' | 'LIVE') {
      const providerOrderId = 'order_' + randomUUID().replaceAll('-', '');
      const campaign = await prisma.adCampaign.create({
        data: {
          authUserId: owner,
          draftId: randomUUID(),
          budgetPaise: 100n,
          creative: {},
          paymentOrder: {
            create: {
              mode,
              providerOrderId,
              amountPaise: 100n,
              receipt: randomUUID(),
            },
          },
        },
      });
      return { campaign, providerOrderId };
    }
    const live = await fixture('LIVE');
    const testOrder = await fixture('TEST');
    const payment = {
      id: 'pay_' + randomUUID().replaceAll('-', ''),
      order_id: live.providerOrderId,
      amount: 100,
      currency: 'INR',
      status: 'captured',
      amount_refunded: 0,
    };
    const createdProviderOrderId = 'order_' + randomUUID().replaceAll('-', '');
    const fetchMock = context.mock.method(
      globalThis,
      'fetch',
      async (url: string, options: RequestInit) => {
        if (url.endsWith('/v1/orders')) {
          assert.equal(options.method, 'POST');
          assert.equal(
            new Headers(options.headers).get('authorization'),
            'Basic ' +
              Buffer.from('rzp_live_fixture:fixture-key-secret').toString(
                'base64',
              ),
          );
          assert.equal(typeof options.body, 'string');
          const orderRequest = JSON.parse(String(options.body));
          assert.equal(orderRequest.amount, 100);
          assert.equal(orderRequest.currency, 'INR');
          return Response.json({
            id: createdProviderOrderId,
            receipt: orderRequest.receipt,
            amount: orderRequest.amount,
            currency: orderRequest.currency,
            status: 'created',
            attempts: 0,
          });
        }
        if (url.endsWith(`/v1/payments/${payment.id}`))
          return Response.json(payment);
        assert.equal(
          new URL(url).pathname,
          `/v1/orders/${live.providerOrderId}/payments`,
        );
        return Response.json({ items: [payment], count: 1 });
      },
    );
    const request = (campaignId: string, action: string, user?: string) =>
      app.inject({
        method: 'POST',
        url: `/api/ad-campaigns/${campaignId}/${action}`,
        headers: { origin, ...(user ? { 'x-fixture-user': user } : {}) },
      });
    const webhook = (orderId: string, secret = webhookSecret) => {
      const payload = JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: payment.id, order_id: orderId } } },
      });
      return app.inject({
        method: 'POST',
        url: '/api/webhooks/razorpay-live',
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': createHmac('sha256', secret)
            .update(payload)
            .digest('hex'),
        },
        payload,
      });
    };

    assert.equal((await request(live.campaign.id, 'checkout')).statusCode, 401);
    assert.equal(
      (await request(live.campaign.id, 'checkout', owner)).statusCode,
      503,
    );
    assert.equal(
      (await request(live.campaign.id, 'confirm', randomUUID())).statusCode,
      503,
    );
    assert.equal(
      (await request(testOrder.campaign.id, 'confirm', owner)).statusCode,
      404,
    );
    assert.equal(
      (await webhook(live.providerOrderId, 'wrong-secret')).statusCode,
      400,
    );
    assert.equal((await webhook(testOrder.providerOrderId)).statusCode, 204);
    assert.equal(fetchMock.mock.callCount(), 0);

    const newCampaign = await prisma.adCampaign.create({
      data: {
        authUserId: owner,
        draftId: randomUUID(),
        budgetPaise: 100n,
        creative: {},
      },
    });
    process.env.HODIVO_RAZORPAY_LIVE_PILOT_CHECKOUT_ENABLED = '1';
    const checkoutApp = Fastify();
    context.after(() => checkoutApp.close());
    registerAdCampaignRoutes(checkoutApp, auth);
    process.env.HODIVO_RAZORPAY_LIVE_PILOT_CHECKOUT_ENABLED = '0';
    const checkout = (id: string, user: string) =>
      checkoutApp.inject({
        method: 'POST',
        url: `/api/ad-campaigns/${id}/checkout`,
        headers: { origin, 'x-fixture-user': user },
      });
    assert.equal(
      (await checkout(newCampaign.id, randomUUID())).statusCode,
      503,
    );
    assert.equal(
      (await checkout(testOrder.campaign.id, owner)).statusCode,
      404,
    );
    assert.equal(fetchMock.mock.callCount(), 0);
    const prepared = await checkout(newCampaign.id, owner);
    assert.equal(prepared.statusCode, 200);
    assert.deepEqual(prepared.json().order, {
      id: createdProviderOrderId,
      key: 'rzp_live_fixture',
    });
    const savedOrder = await prisma.adCampaignPaymentOrder.findUniqueOrThrow({
      where: { campaignId: newCampaign.id },
    });
    assert.equal(savedOrder.mode, 'LIVE');
    assert.equal(savedOrder.amountPaise, 100n);
    assert.equal(fetchMock.mock.callCount(), 1);

    const [confirmed, captured] = await Promise.all([
      request(live.campaign.id, 'confirm', owner),
      webhook(live.providerOrderId),
    ]);
    assert.equal(confirmed.statusCode, 200);
    assert.deepEqual(confirmed.json(), { state: 'captured' });
    assert.equal(captured.statusCode, 204);
    assert.equal((await webhook(live.providerOrderId)).statusCode, 204);
    assert.equal(
      (
        await prisma.adCampaign.findUniqueOrThrow({
          where: { id: live.campaign.id },
        })
      ).fundedPaise,
      100n,
    );
    assert.equal(
      (
        await prisma.adCampaign.findUniqueOrThrow({
          where: { id: testOrder.campaign.id },
        })
      ).fundedPaise,
      0n,
    );
    assert.equal(
      await prisma.syncOutbox.count({ where: { entityId: owner } }),
      1,
    );
  },
);

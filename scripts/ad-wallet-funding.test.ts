import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import type { AppAuth } from '../src/auth/auth.js';
import { prisma } from '../src/db.js';
import { saveLocalCampaign } from '../src/lib/ad-campaign.js';
import {
  issueAdDelivery,
  recordAdDeliveryEvent,
} from '../src/lib/ad-delivery-ledger.js';

const origin = 'http://localhost:8080';
const secret = 'fixture-secret';
const webhookSecret = 'fixture-webhook-secret';
const owner = randomUUID();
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

test('wallet routes are disabled by default', async () => {
  const app = buildApp(auth, {
    AUTH_ENABLED: 'true',
    HODIVO_AD_WALLET_ENABLED: '',
  });
  try {
    for (const [method, url] of [
      ['GET', '/api/ad-wallet'],
      ['POST', '/api/ad-wallet/topups'],
      ['POST', `/api/ad-wallet/topups/${randomUUID()}/confirm`],
      ['POST', `/api/ad-campaigns/${randomUUID()}/budget`],
    ] as const) {
      assert.equal(
        (
          await app.inject({
            method,
            url,
            headers: { origin, 'x-fixture-user': owner },
          })
        ).statusCode,
        404,
      );
    }
  } finally {
    await app.close();
  }
});

test(
  'topups and campaign funding preserve money and history',
  {
    skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1',
  },
  async (t) => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    assert.equal(database.pathname, '/hodivo');
    const previous = { ...process.env };
    process.env.HODIVO_AD_WALLET_ENABLED = '1';
    process.env.HODIVO_RAZORPAY_TEST_KEY_ID = 'rzp_test_fixture';
    process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = secret;
    const app = buildApp(auth, {
      ...process.env,
      AUTH_ENABLED: 'true',
      HODIVO_RAZORPAY_TEST_WEBHOOK_SECRET: webhookSecret,
    });
    const providerOrder = 'order_' + randomUUID().replaceAll('-', '');
    const payment = {
      id: 'pay_' + randomUUID().replaceAll('-', ''),
      order_id: providerOrder,
      amount: 1000,
      currency: 'INR',
      status: 'captured',
      amount_refunded: 0,
    };
    t.mock.method(
      globalThis,
      'fetch',
      async (input: string, init?: RequestInit) => {
        const path = new URL(input).pathname;
        if (path === '/v1/orders' && init?.method === 'POST') {
          const body = JSON.parse(String(init.body)) as {
            receipt: string;
            amount: number;
            currency: string;
          };
          return Response.json({
            id: providerOrder,
            ...body,
            status: 'created',
          });
        }
        if (path === `/v1/payments/${payment.id}`)
          return Response.json(payment);
        assert.equal(path, `/v1/orders/${providerOrder}/payments`);
        return Response.json({ count: 1, items: [payment] });
      },
    );
    const request = (
      method: 'GET' | 'POST' | 'DELETE',
      url: string,
      payload?: object,
      user = owner,
    ) =>
      app.inject({
        method,
        url,
        payload,
        headers: { origin, 'x-fixture-user': user },
      });
    const balance = async () =>
      (await prisma.adWallet.findUnique({ where: { authUserId: owner } }))
        ?.balancePaise ?? 0n;
    const entries = () =>
      prisma.adWalletEntry.findMany({ where: { authUserId: owner } });
    const campaignRow = (id: string) =>
      prisma.adCampaign.findUniqueOrThrow({ where: { id } });
    const budget = (
      id: string,
      budgetPaise: number,
      requestId = randomUUID(),
      user = owner,
    ) =>
      request(
        'POST',
        `/api/ad-campaigns/${id}/budget`,
        { budgetPaise, requestId },
        user,
      );
    try {
      await prisma.authUser.create({
        data: {
          id: owner,
          name: 'Wallet fixture',
          email: `${owner}@example.invalid`,
        },
      });
      const topup = await request('POST', '/api/ad-wallet/topups', {
        amountPaise: 1000,
        requestId: randomUUID(),
      });
      assert.equal(topup.statusCode, 200);
      const order = await prisma.adCampaignPaymentOrder.findFirstOrThrow({
        where: { providerOrderId: providerOrder },
      });
      const callback = {
        razorpay_payment_id: payment.id,
        razorpay_order_id: providerOrder,
        razorpay_signature: createHmac('sha256', secret)
          .update(`${providerOrder}|${payment.id}`)
          .digest('hex'),
      };
      const body = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: { entity: { id: payment.id, order_id: providerOrder } },
        },
      });
      const confirm = () =>
        request('POST', `/api/ad-wallet/topups/${order.id}/confirm`, callback);
      const webhook = () =>
        app.inject({
          method: 'POST',
          url: '/api/webhooks/razorpay-test',
          payload: body,
          headers: {
            'content-type': 'application/json',
            'x-razorpay-signature': createHmac('sha256', webhookSecret)
              .update(body)
              .digest('hex'),
          },
        });
      const [confirmed, delivered] = await Promise.all([confirm(), webhook()]);
      assert.equal(confirmed.statusCode, 200);
      assert.equal(delivered.statusCode, 204);
      await confirm();
      await webhook();
      assert.equal(await balance(), 1000n);
      assert.equal(
        (await entries()).filter((entry) => entry.kind === 'TOPUP').length,
        1,
      );

      const campaign = await prisma.adCampaign.create({
        data: {
          authUserId: owner,
          draftId: randomUUID(),
          budgetPaise: 100n,
          creative: {},
        },
      });
      assert.equal((await budget(campaign.id, 1100)).statusCode, 409);
      assert.equal(await balance(), 1000n);
      assert.equal(
        (await budget(campaign.id, 500, randomUUID(), randomUUID())).statusCode,
        404,
      );
      const key = randomUUID();
      assert.equal((await budget(campaign.id, 500, key)).statusCode, 200);
      assert.equal((await budget(campaign.id, 500, key)).statusCode, 200);
      assert.equal(await balance(), 500n);
      assert.equal((await campaignRow(campaign.id)).fundedPaise, 500n);
      await prisma.adCampaign.update({
        where: { id: campaign.id },
        data: { spentPaise: 200n },
      });
      assert.equal((await budget(campaign.id, 100)).statusCode, 409);
      assert.equal(
        (await request('POST', `/api/ad-campaigns/${campaign.id}/pause`))
          .statusCode,
        200,
      );
      await request('POST', `/api/ad-campaigns/${campaign.id}/pause`);
      assert.equal(await balance(), 800n);
      assert.equal((await campaignRow(campaign.id)).fundedPaise, 200n);
      assert.equal((await campaignRow(campaign.id)).budgetPaise, 500n);
      const other = await prisma.adCampaign.create({
        data: {
          authUserId: owner,
          draftId: randomUUID(),
          budgetPaise: 100n,
          creative: {},
        },
      });
      assert.equal((await budget(other.id, 700)).statusCode, 200);
      assert.equal(
        (await request('POST', `/api/ad-campaigns/${campaign.id}/resume`))
          .statusCode,
        409,
      );
      assert.equal(await balance(), 100n);
      assert.equal(
        (await request('DELETE', `/api/ad-campaigns/${other.id}`)).statusCode,
        200,
      );
      assert.equal(await balance(), 800n);
      assert.ok((await campaignRow(other.id)).deletedAt);

      const race = await prisma.adCampaign.create({
        data: {
          authUserId: owner,
          draftId: randomUUID(),
          budgetPaise: 100n,
          fundedPaise: 100n,
          creative: {},
        },
      });
      const delivery = await issueAdDelivery(
        race.id,
        'home',
        new Date(Date.now() + 60_000),
      );
      assert.ok(delivery);
      const before = await balance();
      const [pause] = await Promise.all([
        request('POST', `/api/ad-campaigns/${race.id}/pause`),
        recordAdDeliveryEvent(delivery.id, 'view', race.id),
      ]);
      assert.equal(pause.statusCode, 200);
      const raced = await campaignRow(race.id);
      assert.equal(raced.fundedPaise, raced.spentPaise);
      assert.equal(await balance(), before + 100n - raced.spentPaise);

      const history = await entries();
      await prisma.authUser.delete({ where: { id: owner } });
      assert.deepEqual(await entries(), history);
      assert.equal(await balance(), 800n + 100n - raced.spentPaise);
    } finally {
      await app.close();
      await prisma.syncOutbox.deleteMany({ where: { entityId: owner } });
      await prisma.authUser.deleteMany({ where: { id: owner } });
      await prisma.adCampaignPaymentOrder.deleteMany({
        where: { authUserId: owner },
      });
      await prisma.adWalletEntry.deleteMany({ where: { authUserId: owner } });
      await prisma.adWallet.deleteMany({ where: { authUserId: owner } });
      for (const key of [
        'HODIVO_AD_WALLET_ENABLED',
        'HODIVO_RAZORPAY_TEST_KEY_ID',
        'HODIVO_RAZORPAY_TEST_KEY_SECRET',
      ] as const) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
      await prisma.$disconnect();
    }
  },
);

test(
  'money is never lost or doubled when payments, budgets and releases overlap',
  { skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1' },
  async (t) => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    const env = {
      HODIVO_AD_WALLET_ENABLED: '1',
      HODIVO_RAZORPAY_TEST_KEY_ID: 'rzp_test_fixture',
      HODIVO_RAZORPAY_TEST_KEY_SECRET: secret,
    };
    for (const [key, value] of Object.entries(env)) {
      const old = process.env[key];
      process.env[key] = value;
      t.after(() => {
        if (old === undefined) delete process.env[key];
        else process.env[key] = old;
      });
    }
    const app = buildApp(auth, {
      ...process.env,
      AUTH_ENABLED: 'true',
      HODIVO_RAZORPAY_TEST_WEBHOOK_SECRET: webhookSecret,
    });
    const user = randomUUID();
    const providerId = (prefix: string) =>
      prefix + randomUUID().replaceAll('-', '');
    const payments = new Map<string, { id: string; order_id: string }>();
    let ordersCreated = 0;
    t.mock.method(
      globalThis,
      'fetch',
      async (input: string, init?: RequestInit) => {
        const path = new URL(input).pathname;
        if (path === '/v1/orders' && init?.method === 'POST') {
          ordersCreated++;
          return Response.json({
            id: providerId('order_'),
            ...(JSON.parse(String(init.body)) as object),
            status: 'created',
          });
        }
        const payment = payments.get(path.split('/').at(-1) ?? '');
        assert.ok(payment, `Unexpected provider call ${path}`);
        return Response.json(payment);
      },
    );
    const request = (
      method: 'GET' | 'POST' | 'DELETE',
      url: string,
      payload?: object,
      as: string = user,
    ) =>
      app.inject({
        method,
        url,
        payload,
        headers: { origin, 'x-fixture-user': as },
      });
    const wallet = async () => {
      const response = await request('GET', '/api/ad-wallet');
      assert.equal(response.statusCode, 200);
      return response.json<{
        balancePaise: number;
        entries: { kind: string; amountPaise: number }[];
      }>();
    };
    const balance = async () => (await wallet()).balancePaise;
    const row = (id: string) =>
      prisma.adCampaign.findUniqueOrThrow({ where: { id } });
    const newCampaign = (data: object = {}) =>
      prisma.adCampaign.create({
        data: {
          authUserId: user,
          draftId: randomUUID(),
          budgetPaise: 1000n,
          creative: {},
          ...data,
        },
      });
    const budget = (
      id: string,
      budgetPaise: number,
      requestId = randomUUID(),
    ) =>
      request('POST', `/api/ad-campaigns/${id}/budget`, {
        budgetPaise,
        requestId,
      });
    const checkout = async (id: string) => {
      const response = await request(
        'POST',
        `/api/ad-campaigns/${id}/checkout`,
      );
      assert.equal(response.statusCode, 200);
      return response.json<{ order: { id: string } }>().order.id;
    };
    const capture = async (orderId: string, amount: number) => {
      const id = providerId('pay_');
      payments.set(id, {
        id,
        order_id: orderId,
        ...{ amount, currency: 'INR', status: 'captured', amount_refunded: 0 },
      });
      const body = JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id, order_id: orderId } } },
      });
      const deliver = async () => {
        const response = await app.inject({
          method: 'POST',
          url: '/api/webhooks/razorpay-test',
          payload: body,
          headers: {
            'content-type': 'application/json',
            'x-razorpay-signature': createHmac('sha256', webhookSecret)
              .update(body)
              .digest('hex'),
          },
        });
        assert.equal(response.statusCode, 204);
      };
      await deliver();
      return deliver;
    };

    try {
      await prisma.authUser.create({
        data: {
          id: user,
          name: 'Wallet risk fixture',
          email: `${user}@example.invalid`,
        },
      });

      // Top-up input, replay and ownership.
      const requestId = randomUUID();
      for (const body of [
        { amountPaise: 99, requestId },
        { amountPaise: 10_000_001, requestId },
        { amountPaise: 100.5, requestId },
        { amountPaise: '1000', requestId },
        { amountPaise: 1000, requestId: 'x' },
        { amountPaise: 1000, requestId, extra: 1 },
        {},
      ])
        assert.equal(
          (await request('POST', '/api/ad-wallet/topups', body)).statusCode,
          400,
        );
      assert.equal(ordersCreated, 0);
      const topup = (amountPaise = 1000, as: string = user) =>
        request(
          'POST',
          '/api/ad-wallet/topups',
          { amountPaise, requestId },
          as,
        );
      const first = (await topup()).json<{ order: { id: string } }>();
      assert.deepEqual((await topup()).json(), first);
      assert.equal(ordersCreated, 1);
      assert.equal((await topup(2000)).statusCode, 409);
      assert.equal((await topup(1000, randomUUID())).statusCode, 409);
      const confirmUrl = `/api/ad-wallet/topups/${requestId}/confirm`;
      assert.equal(
        (await request('POST', confirmUrl, {}, randomUUID())).statusCode,
        404,
      );
      assert.equal(
        (await request('GET', '/api/ad-wallet', undefined, '')).statusCode,
        401,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/ad-wallet/topups',
            payload: { amountPaise: 1000, requestId: randomUUID() },
            headers: { origin: 'http://evil.test', 'x-fixture-user': user },
          })
        ).statusCode,
        403,
      );
      assert.equal(await balance(), 0);
      const replayTopup = await capture(first.order.id, 1000);
      await replayTopup();
      assert.equal(await balance(), 1000);
      const again = (await topup()).json<{
        preparation: string;
        order: unknown;
      }>();
      assert.equal(again.preparation, 'paid');
      assert.equal(again.order, null);
      assert.deepEqual(
        (
          await request('GET', '/api/ad-wallet', undefined, randomUUID())
        ).json(),
        { balancePaise: 0, entries: [] },
      );

      // Two ads race for a balance that covers one.
      const [a, b] = [await newCampaign(), await newCampaign()];
      const raced = await Promise.all([budget(a.id, 700), budget(b.id, 700)]);
      assert.deepEqual(raced.map((r) => r.statusCode).sort(), [200, 409]);
      assert.equal(
        raced
          .find((r) => r.statusCode === 409)
          ?.json<{ shortfallPaise: number }>().shortfallPaise,
        400,
      );
      assert.equal(await balance(), 300);
      const [funded, unfunded] = raced[0].statusCode === 200 ? [a, b] : [b, a];

      // An old request replayed after a newer one must not bring its budget back.
      const old = randomUUID();
      assert.equal((await budget(funded.id, 800, old)).statusCode, 200);
      assert.equal((await budget(funded.id, 500)).statusCode, 200);
      assert.equal((await budget(funded.id, 800, old)).statusCode, 200);
      assert.equal((await row(funded.id)).budgetPaise, 500n);
      assert.equal(await balance(), 500);

      // Saving the draft again must not change a budget that holds money.
      await saveLocalCampaign(user, {
        draftId: funded.draftId,
        budgetPaise: 100,
      });
      assert.equal((await row(funded.id)).budgetPaise, 500n);

      // Paying directly while the wallet funds the same ad keeps both sums.
      const openOrder = await checkout(unfunded.id);
      assert.equal((await budget(unfunded.id, 200)).statusCode, 200);
      const replayDirect = await capture(openOrder, 1000);
      await replayDirect();
      assert.equal((await row(unfunded.id)).fundedPaise, 200n);
      assert.equal(await balance(), 1300);

      // A directly paid ad that spent under ₹1 releases, resumes and deletes.
      const direct = await newCampaign();
      const replayFunding = await capture(await checkout(direct.id), 1000);
      assert.equal((await row(direct.id)).fundedPaise, 1000n);
      await prisma.adCampaign.update({
        where: { id: direct.id },
        data: { spentPaise: 1n },
      });
      const act = (id: string, action: string) =>
        request('POST', `/api/ad-campaigns/${id}/${action}`);
      const pauses = await Promise.all([
        act(direct.id, 'pause'),
        act(direct.id, 'pause'),
      ]);
      assert.deepEqual(pauses.map((r) => r.statusCode).sort(), [200, 409]);
      assert.equal(await balance(), 2299);
      await replayFunding();
      assert.equal((await row(direct.id)).fundedPaise, 1n);
      assert.equal(await balance(), 2299);
      assert.equal((await act(direct.id, 'resume')).statusCode, 200);
      assert.equal((await row(direct.id)).fundedPaise, 1000n);
      assert.equal(await balance(), 1300);
      const deletes = await Promise.all(
        [1, 2].map(() => request('DELETE', `/api/ad-campaigns/${direct.id}`)),
      );
      assert.deepEqual(deletes.map((r) => r.statusCode).sort(), [200, 404]);
      assert.equal((await row(direct.id)).unspentOnDeletePaise, 999n);
      assert.equal(await balance(), 2299);

      // A payment that arrives after the ad was paused or deleted.
      for (const [index, stop] of ['pause', 'delete'].entries()) {
        const late = await newCampaign();
        const orderId = await checkout(late.id);
        const stopped =
          stop === 'pause'
            ? await act(late.id, 'pause')
            : await request('DELETE', `/api/ad-campaigns/${late.id}`);
        assert.equal(stopped.statusCode, 200);
        await (
          await capture(orderId, 1000)
        )();
        assert.equal((await row(late.id)).fundedPaise, 0n);
        assert.equal(await balance(), 2299 + 1000 * (index + 1));
      }

      // Rejected ads keep their money and stay as they are.
      const rejected = await newCampaign({
        fundedPaise: 1000n,
        deliveryState: 'rejected',
        rejectedAt: new Date(),
      });
      for (const response of [
        await budget(rejected.id, 100),
        await act(rejected.id, 'pause'),
        await act(rejected.id, 'resume'),
        await request('DELETE', `/api/ad-campaigns/${rejected.id}`),
      ])
        assert.equal(response.statusCode, 409);
      assert.equal((await row(rejected.id)).fundedPaise, 1000n);
      assert.equal(await balance(), 4299);

      // Switching the wallet off restores the old pause, resume and delete.
      const plain = await newCampaign({ fundedPaise: 1000n });
      process.env.HODIVO_AD_WALLET_ENABLED = '';
      assert.equal((await act(plain.id, 'pause')).statusCode, 200);
      assert.equal(
        (await request('DELETE', `/api/ad-campaigns/${plain.id}`)).statusCode,
        409,
      );
      assert.equal((await act(plain.id, 'resume')).statusCode, 200);
      assert.equal((await row(plain.id)).fundedPaise, 1000n);
      process.env.HODIVO_AD_WALLET_ENABLED = '1';
      // Paused before the wallet existed: resuming must not charge twice.
      await prisma.adCampaign.update({
        where: { id: plain.id },
        data: { deliveryState: 'paused', pausedAt: new Date() },
      });
      assert.equal((await act(plain.id, 'resume')).statusCode, 200);
      assert.equal(await balance(), 4299);

      // A paid top-up is credited after the switch is off and the account is gone.
      const lateTopup = await request('POST', '/api/ad-wallet/topups', {
        amountPaise: 1000,
        requestId: randomUUID(),
      });
      const history = await wallet();
      assert.equal(
        history.entries.reduce((sum, entry) => sum + entry.amountPaise, 0),
        history.balancePaise,
      );
      await prisma.authUser.delete({ where: { id: user } });
      process.env.HODIVO_AD_WALLET_ENABLED = '';
      await capture(lateTopup.json<{ order: { id: string } }>().order.id, 1000);
      assert.equal(await balance(), 5299);
    } finally {
      await app.close();
      await prisma.syncOutbox.deleteMany({ where: { entityId: user } });
      await prisma.authUser.deleteMany({ where: { id: user } });
      await prisma.adCampaignPaymentOrder.deleteMany({
        where: { authUserId: user },
      });
      await prisma.adWallet.deleteMany({ where: { authUserId: user } });
      await prisma.$disconnect();
    }
  },
);

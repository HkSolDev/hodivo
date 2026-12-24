import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import test from 'node:test';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { prisma, prismaRead } from '../src/db.js';
import {
  campaignSummary,
  listLocalCampaigns,
} from '../src/lib/ad-campaign.js';
import {
  campaignCheckoutStatus,
  campaignPayment,
} from '../src/lib/ad-campaign-payment.js';
import { syncAdvertiser } from '../src/lib/ad-replica.js';
import { razorpayTestClient } from '../src/lib/razorpay-test.js';
import {
  parseRetryAttempt,
  registerAdCampaignRoutes,
} from '../src/routes/ad-campaigns.js';

test(
  'Razorpay order preparation shares one POST and recovers a lost response',
  {
    skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1',
  },
  async (context) => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    assert.equal(database.pathname, '/hodivo');

    const originalKey = process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
    const originalSecret = process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
    process.env.HODIVO_RAZORPAY_TEST_KEY_ID = 'rzp_test_fixture';
    process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = 'fixture-secret';
    const ownerId = randomUUID();
    const provider = new EventEmitter();
    const createSent = once(provider, 'create');
    let createCalls = 0;
    let savedProviderOrder:
      | {
          id: string;
          receipt: string;
          amount: number;
          currency: string;
          status: string;
        }
      | undefined;
    let lookup: 'empty' | 'wrong-amount' | 'wrong-receipt' | 'exact' = 'empty';
    let checkoutOrder = { status: 'created', attempts: 0 };
    let checkoutPayments: unknown[] | null = [];

    context.mock.method(
      globalThis,
      'fetch',
      async (input: string, init?: RequestInit) => {
        const url = new URL(input);
        assert.equal(url.origin, 'https://api.razorpay.com');
        if (url.pathname === '/v1/orders/order_fixture1') {
          assert.equal(init?.method, 'GET');
          return Response.json({ ...savedProviderOrder, ...checkoutOrder });
        }
        if (url.pathname === '/v1/orders/order_fixture1/payments') {
          assert.equal(init?.method, 'GET');
          if (!checkoutPayments) return new Response(null, { status: 503 });
          return Response.json({
            count: checkoutPayments.length,
            items: checkoutPayments,
          });
        }
        assert.equal(url.pathname, '/v1/orders');
        if (init?.method === 'POST') {
          createCalls++;
          assert.equal(createCalls, 1, 'Only the reservation owner may POST');
          const payload = JSON.parse(String(init.body)) as {
            receipt: string;
            amount: number;
            currency: string;
            partial_payment: boolean;
          };
          assert.equal(payload.amount, 100);
          assert.equal(payload.currency, 'INR');
          assert.equal(payload.partial_payment, false);
          savedProviderOrder = {
            id: `order_fixture${createCalls}`,
            receipt: payload.receipt,
            amount: payload.amount,
            currency: payload.currency,
            status: 'created',
          };
          const finishCreate = once(provider, 'finish');
          provider.emit('create');
          await finishCreate;
          throw new Error('Simulated lost Razorpay create response');
        }
        assert.equal(
          url.searchParams.get('receipt'),
          savedProviderOrder?.receipt,
        );
        const items =
          lookup === 'empty' || !savedProviderOrder
            ? []
            : [
                {
                  ...savedProviderOrder,
                  amount: lookup === 'wrong-amount' ? 101 : 100,
                  receipt:
                    lookup === 'wrong-receipt'
                      ? 'unrelated-receipt'
                      : savedProviderOrder.receipt,
                },
              ];
        return Response.json({ items });
      },
    );

    try {
      const gateway = razorpayTestClient();
      assert.ok(gateway);
      await prisma.authUser.create({
        data: {
          id: ownerId,
          name: 'Order fixture',
          email: `${ownerId}@example.invalid`,
        },
      });
      const campaign = await prisma.adCampaign.create({
        data: {
          authUserId: ownerId,
          draftId: randomUUID(),
          budgetPaise: 100n,
          creative: {},
        },
      });
      const alice = campaignPayment(ownerId, campaign.id, 'checkout', gateway);
      void alice.catch(() => undefined);
      await Promise.race([
        createSent,
        alice.then(() =>
          assert.fail('Checkout returned before the create request'),
        ),
      ]);
      try {
        const bob = await campaignPayment(
          ownerId,
          campaign.id,
          'checkout',
          gateway,
        );
        assert.equal(bob?.preparation, 'preparing');
        assert.equal(bob?.order, null);
      } finally {
        provider.emit('finish');
      }
      assert.equal((await alice)?.preparation, 'preparing');

      const pending = await campaignPayment(
        ownerId,
        campaign.id,
        'checkout',
        gateway,
      );
      assert.equal(pending?.preparation, 'preparing');
      assert.equal(pending?.order, null);
      for (const mismatch of ['wrong-amount', 'wrong-receipt'] as const) {
        lookup = mismatch;
        await assert.rejects(
          campaignPayment(ownerId, campaign.id, 'checkout', gateway),
          /Unexpected Razorpay order/,
        );
      }
      lookup = 'exact';
      const recovered = await campaignPayment(
        ownerId,
        campaign.id,
        'checkout',
        gateway,
      );
      assert.equal(recovered?.preparation, 'ready');
      assert.equal(recovered?.order?.id, 'order_fixture1');
      const persisted = await prisma.adCampaignPaymentOrder.findUniqueOrThrow({
        where: { campaignId: campaign.id },
      });
      assert.equal(persisted.receipt, savedProviderOrder?.receipt);
      assert.equal(persisted.providerOrderId, 'order_fixture1');
      assert.equal(persisted.providerStatus, 'created');
      const repeated = await campaignPayment(
        ownerId,
        campaign.id,
        'checkout',
        gateway,
      );
      assert.deepEqual(repeated?.order, recovered?.order);
      const status = () =>
        campaignCheckoutStatus(ownerId, campaign.id, gateway);
      const ready = {
        state: 'ready',
        order: {
          id: 'order_fixture1',
          key: gateway.key,
          amount: 100,
          currency: 'INR',
        },
      };
      assert.deepEqual(await Promise.all([status(), status()]), [ready, ready]);
      assert.equal(
        await campaignCheckoutStatus(randomUUID(), campaign.id, gateway),
        null,
      );
      checkoutOrder = { status: 'attempted', attempts: 1 };
      assert.equal((await status())?.state, 'pending');
      const payment = {
        id: 'pay_fixture1',
        order_id: 'order_fixture1',
        amount: 100,
        currency: 'INR',
      };
      for (const paymentStatus of ['authorized', 'captured']) {
        checkoutPayments = [{ ...payment, status: paymentStatus }];
        assert.equal((await status())?.state, 'pending');
      }
      checkoutPayments = null;
      assert.equal((await status())?.state, 'pending');
      checkoutPayments = [{ ...payment, status: 'failed' }];
      assert.deepEqual(await status(), ready);
      assert.equal(
        (
          await prisma.adCampaign.findUniqueOrThrow({
            where: { id: campaign.id },
          })
        ).fundedPaise,
        0n,
      );
      assert.equal(createCalls, 1);
    } finally {
      provider.emit('finish');
      if (originalKey === undefined)
        delete process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
      else process.env.HODIVO_RAZORPAY_TEST_KEY_ID = originalKey;
      if (originalSecret === undefined)
        delete process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
      else process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = originalSecret;
      await prisma.authUser.deleteMany({ where: { id: ownerId } });
      if (prismaRead !== prisma) {
        await prismaRead.authUser.deleteMany({ where: { id: ownerId } });
        await prismaRead.$disconnect();
      }
      await prisma.$disconnect();
    }
  },
);

test(
  'only a definite rejection permits one retry of the same reservation',
  {
    skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1',
  },
  async (context) => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    assert.equal(database.pathname, '/hodivo');

    const originalKey = process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
    const originalSecret = process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
    process.env.HODIVO_RAZORPAY_TEST_KEY_ID = 'rzp_test_fixture';
    process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = 'fixture-secret';
    const requests: unknown[] = [];
    context.mock.method(
      globalThis,
      'fetch',
      async (_url: string, init?: RequestInit) => {
        if (init?.method !== 'POST') return Response.json({ items: [] });
        const body = JSON.parse(String(init.body));
        requests.push(body);
        if (requests.length <= 2) return new Response(null, { status: 401 });
        return new Response('{"id":', { status: 200 });
      },
    );

    const gateway = razorpayTestClient();
    assert.ok(gateway);
    const ownerId = randomUUID();
    try {
      await prisma.authUser.create({
        data: {
          id: ownerId,
          name: 'Retry fixture',
          email: `${ownerId}@example.invalid`,
        },
      });
      const campaign = await prisma.adCampaign.create({
        data: {
          authUserId: ownerId,
          draftId: randomUUID(),
          budgetPaise: 100n,
          creative: {},
        },
      });
      const prepare = (retryAttempt?: number) =>
        campaignPayment(
          ownerId,
          campaign.id,
          'checkout',
          gateway,
          retryAttempt,
        );

      assert.equal(await prepare(1), null);
      assert.equal(requests.length, 0);
      assert.equal(
        await prisma.adCampaignPaymentOrder.findUnique({
          where: { campaignId: campaign.id },
        }),
        null,
      );

      const rejected = await prepare();
      assert.equal(rejected?.preparation, 'rejected');
      assert.ok(rejected.retryAttempt);
      assert.equal((await prepare())?.retryAttempt, rejected.retryAttempt);
      assert.equal(requests.length, 1);

      await Promise.all([
        prepare(rejected.retryAttempt),
        prepare(rejected.retryAttempt),
      ]);
      assert.equal(requests.length, 2);
      assert.deepEqual(requests[0], requests[1]);

      const rejectedAgain = await prepare(rejected.retryAttempt);
      assert.equal(rejectedAgain?.preparation, 'rejected');
      assert.ok(rejectedAgain.retryAttempt);
      assert.notEqual(rejectedAgain.retryAttempt, rejected.retryAttempt);
      assert.equal(requests.length, 2);

      assert.equal(
        (await prepare(rejectedAgain.retryAttempt))?.preparation,
        'preparing',
      );
      assert.equal(
        (await prepare(rejectedAgain.retryAttempt))?.preparation,
        'preparing',
      );
      assert.equal(requests.length, 3);
      assert.deepEqual(requests[0], requests[2]);
    } finally {
      if (originalKey === undefined)
        delete process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
      else process.env.HODIVO_RAZORPAY_TEST_KEY_ID = originalKey;
      if (originalSecret === undefined)
        delete process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
      else process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = originalSecret;
      await prisma.authUser.deleteMany({ where: { id: ownerId } });
      if (prismaRead !== prisma) {
        await prismaRead.authUser.deleteMany({ where: { id: ownerId } });
        await prismaRead.$disconnect();
      }
      await prisma.$disconnect();
    }
  },
);

test('campaignSummary derives checkoutStarted from paymentOrder providerOrderId or legacy razorpayOrderId', () => {
  const base = {
    id: randomUUID(),
    draftId: randomUUID(),
    creative: { headline: 'Summary test' },
    budgetPaise: 500n,
    fundedPaise: 0n,
    spentPaise: 0n,
    razorpayOrderId: null,
  };

  assert.equal(
    campaignSummary({ ...base, paymentOrder: null }).checkoutStarted,
    false,
  );
  assert.equal(
    campaignSummary({ ...base, paymentOrder: { providerOrderId: null } })
      .checkoutStarted,
    false,
  );
  assert.equal(
    campaignSummary({
      ...base,
      paymentOrder: { providerOrderId: 'order_provider1' },
    }).checkoutStarted,
    true,
  );
  assert.equal(
    campaignSummary({
      ...base,
      razorpayOrderId: 'order_legacy1',
      paymentOrder: null,
    }).checkoutStarted,
    true,
  );
});

test(
  'definitive non-401 rejections allow retry while ambiguous createOrder failures reconcile by receipt',
  {
    skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1',
  },
  async (context) => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    assert.equal(database.pathname, '/hodivo');

    const originalKey = process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
    const originalSecret = process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
    process.env.HODIVO_RAZORPAY_TEST_KEY_ID = 'rzp_test_fixture';
    process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = 'fixture-secret';

    let postStatus = 400;
    let postCalls = 0;
    let findMode: 'empty' | 'throw' | 'found' = 'empty';
    let lastReceipt = '';
    const reconciledOrderId = 'order_' + randomUUID().replaceAll('-', '');
    context.mock.method(
      globalThis,
      'fetch',
      async (_input: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          postCalls++;
          const body = JSON.parse(String(init.body)) as {
            receipt: string;
            amount: number;
            currency: string;
          };
          assert.equal(body.amount, 100);
          assert.equal(body.currency, 'INR');
          lastReceipt = body.receipt;
          return new Response(null, { status: postStatus });
        }
        if (findMode === 'throw') return new Response(null, { status: 503 });
        if (findMode === 'empty') return Response.json({ items: [] });
        return Response.json({
          items: [
            {
              id: reconciledOrderId,
              receipt: lastReceipt,
              amount: 100,
              currency: 'INR',
              status: 'created',
            },
          ],
        });
      },
    );

    const gateway = razorpayTestClient();
    assert.ok(gateway);
    const ownerId = randomUUID();
    try {
      await prisma.authUser.create({
        data: {
          id: ownerId,
          name: 'Recovery fixture',
          email: `${ownerId}@example.invalid`,
        },
      });
      const campaign = await prisma.adCampaign.create({
        data: {
          authUserId: ownerId,
          draftId: randomUUID(),
          budgetPaise: 100n,
          creative: {},
        },
      });
      const prepare = (retryAttempt?: number) =>
        campaignPayment(
          ownerId,
          campaign.id,
          'checkout',
          gateway,
          retryAttempt,
        );

      // Definitive non-401 rejections mark creationRejected and permit retry.
      let attempt: number | undefined;
      for (const status of [400, 403, 404, 422]) {
        postStatus = status;
        const res = await prepare(attempt);
        assert.equal(res?.preparation, 'rejected');
        assert.equal(res?.campaign.checkoutStarted, false);
        assert.ok(res?.retryAttempt);
        attempt = res.retryAttempt;
      }

      // Ambiguous 500 with failing lookup stays 'preparing' without duplicate POST.
      postStatus = 500;
      findMode = 'throw';
      const prep500 = await prepare(attempt);
      assert.equal(prep500?.preparation, 'preparing');
      assert.equal(prep500?.retryAttempt, null);
      const callsBefore = postCalls;
      // Ambiguous 408/429 on a fresh campaign with empty lookup stay 'preparing'.
      const campaign2 = await prisma.adCampaign.create({
        data: {
          authUserId: ownerId,
          draftId: randomUUID(),
          budgetPaise: 100n,
          creative: {},
        },
      });
      postStatus = 408;
      findMode = 'empty';
      const prep408 = await campaignPayment(
        ownerId,
        campaign2.id,
        'checkout',
        gateway,
      );
      assert.equal(prep408?.preparation, 'preparing');
      assert.equal(postCalls, callsBefore + 1);

      // Ambiguous 429 where Razorpay actually created the order reconciles immediately to 'ready'.
      const campaign3 = await prisma.adCampaign.create({
        data: {
          authUserId: ownerId,
          draftId: randomUUID(),
          budgetPaise: 100n,
          creative: {},
        },
      });
      postStatus = 429;
      findMode = 'found';
      const reconciled = await campaignPayment(
        ownerId,
        campaign3.id,
        'checkout',
        gateway,
      );
      assert.equal(reconciled?.preparation, 'ready');
      assert.equal(reconciled?.order?.id, reconciledOrderId);
      assert.equal(reconciled?.campaign.checkoutStarted, true);
      assert.equal(postCalls, callsBefore + 2);

      if (prismaRead !== prisma) {
        await syncAdvertiser(ownerId, prisma, prismaRead);
        const listed = await listLocalCampaigns(ownerId);
        const synced3 = listed.find((c) => c.id === campaign3.id);
        const synced2 = listed.find((c) => c.id === campaign2.id);
        assert.equal(synced3?.checkoutStarted, true);
        assert.equal(synced2?.checkoutStarted, false);
      }
    } finally {
      if (originalKey === undefined)
        delete process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
      else process.env.HODIVO_RAZORPAY_TEST_KEY_ID = originalKey;
      if (originalSecret === undefined)
        delete process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
      else process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = originalSecret;
      await prisma.authUser.deleteMany({ where: { id: ownerId } });
      if (prismaRead !== prisma) {
        await prismaRead.authUser.deleteMany({ where: { id: ownerId } });
        await prismaRead.$disconnect();
      }
      await prisma.$disconnect();
    }
  },
);

test(
  'checkout route validates retryAttempt and refuses stale retries before provider creation',
  {
    skip: process.env.HODIVO_TEST_CAMPAIGN_RESERVATION !== '1',
  },
  async (context) => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.equal(database.hostname, '127.0.0.1');
    assert.equal(database.port, '55432');
    assert.equal(database.pathname, '/hodivo');

    assert.equal(parseRetryAttempt(undefined), undefined);
    assert.equal(parseRetryAttempt({}), undefined);
    assert.equal(parseRetryAttempt({ retryAttempt: 1 }), 1);
    for (const invalid of [
      null,
      [1],
      { other: 1 },
      { retryAttempt: 1, extra: 2 },
      { retryAttempt: '1' },
      { retryAttempt: 1.5 },
      { retryAttempt: 0 },
      { retryAttempt: -1 },
      { retryAttempt: 2_147_483_647 },
      { retryAttempt: Number.NaN },
    ]) {
      assert.equal(parseRetryAttempt(invalid), null);
    }

    const originalKey = process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
    const originalSecret = process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
    process.env.HODIVO_RAZORPAY_TEST_KEY_ID = 'rzp_test_fixture';
    process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = 'fixture-secret';

    let postCalls = 0;
    context.mock.method(
      globalThis,
      'fetch',
      async (_input: string, init?: RequestInit) => {
        if (init?.method === 'POST') postCalls++;
        return new Response(null, { status: 400 });
      },
    );

    const origin = 'http://localhost:8080';
    const ownerId = randomUUID();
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

    try {
      await prisma.authUser.create({
        data: {
          id: ownerId,
          name: 'Route retry fixture',
          email: `${ownerId}@example.invalid`,
        },
      });
      const campaign = await prisma.adCampaign.create({
        data: {
          authUserId: ownerId,
          draftId: randomUUID(),
          budgetPaise: 100n,
          creative: {},
        },
      });

      const sendCheckout = (payload?: unknown) =>
        app.inject({
          method: 'POST',
          url: `/api/ad-campaigns/${campaign.id}/checkout`,
          payload: payload as string | object | undefined,
          headers: { origin, 'x-fixture-user': ownerId },
        });

      for (const badPayload of [
        [1],
        { other: 1 },
        { retryAttempt: 1, extra: 2 },
        { retryAttempt: '1' },
        { retryAttempt: 1.5 },
        { retryAttempt: 0 },
        { retryAttempt: -1 },
        { retryAttempt: 2_147_483_647 },
      ]) {
        const res = await sendCheckout(badPayload);
        assert.equal(res.statusCode, 400);
        assert.equal(postCalls, 0);
      }

      // Stale retryAttempt before any reservation exists is refused without provider POST.
      const staleBefore = await sendCheckout({ retryAttempt: 1 });
      assert.equal(staleBefore.statusCode, 404);
      assert.equal(postCalls, 0);

      // Missing/empty bodies start the initial attempt and return a retryAttempt.
      const initial = await sendCheckout(undefined);
      assert.equal(initial.statusCode, 200);
      const initialBody = initial.json() as {
        preparation: string;
        retryAttempt: number;
      };
      assert.equal(initialBody.preparation, 'rejected');
      assert.equal(postCalls, 1);

      // Empty {} body returns the existing rejected state without a new POST.
      const emptyRepeat = await sendCheckout({});
      assert.equal(emptyRepeat.statusCode, 200);
      assert.equal(postCalls, 1);

      // Stale retryAttempt (different from initialBody.retryAttempt) refuses provider creation (0 new POSTs).
      const staleAfter = await sendCheckout({
        retryAttempt: initialBody.retryAttempt + 1,
      });
      assert.equal(staleAfter.statusCode, 200);
      const staleAfterBody = staleAfter.json() as {
        preparation: string;
        retryAttempt: number;
      };
      assert.equal(staleAfterBody.preparation, 'rejected');
      assert.equal(staleAfterBody.retryAttempt, initialBody.retryAttempt);
      assert.equal(postCalls, 1);
    } finally {
      await app.close();
      if (originalKey === undefined)
        delete process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
      else process.env.HODIVO_RAZORPAY_TEST_KEY_ID = originalKey;
      if (originalSecret === undefined)
        delete process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
      else process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET = originalSecret;
      await prisma.authUser.deleteMany({ where: { id: ownerId } });
      if (prismaRead !== prisma) {
        await prismaRead.authUser.deleteMany({ where: { id: ownerId } });
        await prismaRead.$disconnect();
      }
      await prisma.$disconnect();
    }
  },
);

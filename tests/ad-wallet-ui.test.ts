// Assumed modules: lib/advertise/ad-wallet-client.ts,
// app/advertise/my-ads/ad-balance-card.tsx, and
// app/advertise/my-ads/[id]/ad-budget-control.tsx.
// Assumed exports and props below are a proposed test interface for the UI.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('wallet client treats 404 as off and does not hide other failures', async (t) => {
  const { getAdWallet } = await import('../lib/advertise/ad-wallet-client');
  let status = 404;
  t.mock.method(globalThis, 'fetch', async (input) => {
    assert.equal(String(input), '/api/ad-wallet');
    return Response.json({ error: 'Unavailable' }, { status });
  });
  assert.equal(await getAdWallet(), null);
  status = 503;
  await assert.rejects(() => getAdWallet());
});

test('budget shortfall is available to the UI and retry uses the same requestId', async (t) => {
  const { changeAdBudget } = await import('../lib/advertise/ad-wallet-client');
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    calls.push({ url: String(input), init });
    return calls.length === 1
      ? Response.json(
          {
            error: 'Your balance is too low. Add money and try again.',
            shortfallPaise: 2500,
          },
          { status: 409 },
        )
      : Response.json({ id: 'ad-1', budgetPaise: 10000 });
  });
  const request = {
    budgetPaise: 10000,
    requestId: '11111111-1111-4111-8111-111111111111',
  };
  const shortfall = await changeAdBudget('ad-1', request);
  assert.equal(shortfall.shortfallPaise, 2500);
  await changeAdBudget('ad-1', request);
  for (const call of calls) {
    assert.equal(call.url, '/api/ad-campaigns/ad-1/budget');
    assert.equal(call.init?.method, 'POST');
    assert.equal(
      new Headers(call.init?.headers).get('content-type'),
      'application/json',
    );
    assert.deepEqual(JSON.parse(String(call.init?.body)), request);
  }
});

test('retrying a top-up keeps the requestId', async (t) => {
  const { prepareAdWalletTopup } =
    await import('../lib/advertise/ad-wallet-client');
  const bodies: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    assert.equal(String(input), '/api/ad-wallet/topups');
    assert.equal(init?.method, 'POST');
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({ state: 'preparing' });
  });
  const request = {
    amountPaise: 50000,
    requestId: '22222222-2222-4222-8222-222222222222',
  };
  await prepareAdWalletTopup(request);
  await prepareAdWalletTopup(request);
  assert.deepEqual(bodies, [request, request]);
});

test('balance card shows the balance, add money, and recent history', async () => {
  const { AdBalanceCard } =
    await import('../app/advertise/my-ads/ad-balance-card');
  const html = renderToStaticMarkup(
    createElement(AdBalanceCard, {
      balancePaise: 12500,
      history: [
        { id: '1', label: 'Added', amountPaise: 20000 },
        { id: '2', label: 'Given to an ad', amountPaise: -10000 },
        { id: '3', label: 'Returned', amountPaise: 2500 },
      ],
    }),
  );
  assert.match(html, /Ad balance/);
  assert.match(html, /₹125\.00/);
  assert.match(html, /Add money/);
  assert.match(html, /Added/);
  assert.match(html, /Given to an ad/);
  assert.match(html, /Returned/);
});

test('wallet budget control shows budget, spent, left, and a shortfall action', async () => {
  const { AdBudgetControl } =
    await import('../app/advertise/my-ads/[id]/ad-budget-control');
  const html = renderToStaticMarkup(
    createElement(AdBudgetControl, {
      budgetPaise: 10000,
      spentPaise: 3000,
      leftPaise: 7000,
      shortfallPaise: 2500,
    }),
  );
  assert.match(html, /Budget/);
  assert.match(html, /₹100\.00/);
  assert.match(html, /Spent/i);
  assert.match(html, /₹30\.00/);
  assert.match(html, /Left/i);
  assert.match(html, /₹70\.00/);
  assert.match(html, /₹25\.00/);
  assert.match(html, /Add money/);
  assert.doesNotMatch(html, /Checkout/i);
});

test('a money request keeps its ID for one amount until it is finished', async () => {
  const { createMoneyRequests } =
    await import('../lib/advertise/ad-wallet-client');
  const requests = createMoneyRequests();
  const first = requests.idFor(10000);
  assert.equal(requests.idFor(10000), first);
  assert.notEqual(requests.idFor(20000), first);
  const second = requests.idFor(10000);
  requests.finish();
  assert.notEqual(requests.idFor(10000), second);
});

const walletAd = {
  id: '11111111-1111-4111-8111-111111111111',
  draftId: '22222222-2222-4222-8222-222222222222',
  headline: 'Wallet ad',
  budgetPaise: 10000,
  fundedPaise: 10000,
  spentPaise: 3000,
  remainingPaise: 7000,
  checkoutStarted: false,
  status: 'funded' as const,
  deliveryState: 'active' as const,
  format: 'text' as const,
  sizes: ['compact'],
  hasArtwork: false,
  businessName: 'Hodivo Prep',
  description: 'Daily mock tests',
  destinationUrl: 'https://hodivo.app/papers',
  destinationHostname: 'hodivo.app',
  usesWallet: true,
};
const releasedAd = {
  ...walletAd,
  fundedPaise: 0,
  spentPaise: 0,
  remainingPaise: 0,
  status: 'awaiting-payment' as const,
  deliveryState: 'paused' as const,
};

test('the ad page says what pause returns and what resume takes', async () => {
  const { CampaignDetailView } =
    await import('../app/advertise/my-ads/[id]/campaign-detail');
  const render = (campaign: typeof walletAd | typeof releasedAd) =>
    renderToStaticMarkup(createElement(CampaignDetailView, { campaign }));

  assert.match(render(walletAd), /Pausing returns the ₹70\.00 left/);
  assert.match(render(walletAd), />Delete<\/button>/);

  const released = render(releasedAd);
  assert.match(released, />Paused</);
  assert.match(released, />Resume<\/button>/);
  assert.match(released, /Resuming takes ₹100\.00 from your ad balance/);
  assert.doesNotMatch(released, /checkout|Pay with Razorpay/i);

  const unpaid = {
    ...releasedAd,
    deliveryState: 'active' as const,
    checkoutStarted: true,
  };
  const unpaidHtml = renderToStaticMarkup(
    createElement(CampaignDetailView, { campaign: unpaid }),
  );
  assert.match(unpaidHtml, />Start ad<\/button>/);
  assert.match(unpaidHtml, />Check payment</);
  assert.doesNotMatch(unpaidHtml, /Prepare checkout|Pay with Razorpay/);
});

test('My ads offers direct checkout only while the wallet is off', async () => {
  const { CampaignList } =
    await import('../app/advertise/my-ads/campaign-list');
  const render = (usesWallet: boolean) =>
    renderToStaticMarkup(
      createElement(CampaignList, { campaigns: [releasedAd], usesWallet }),
    );
  assert.match(render(false), /Prepare checkout/);
  assert.doesNotMatch(render(true), /Prepare checkout/);
  assert.match(render(true), /Resume ad/);
});

test('an unfinished top-up is remembered per user until it is settled', async (t) => {
  const { clearPendingTopup, readPendingTopup, savePendingTopup } =
    await import('../lib/advertise/pending-topup');
  const saved = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const topup = {
    requestId: '22222222-2222-4222-8222-222222222222',
    orderId: 'order_x',
    amountPaise: 50000,
    startedAt: Date.now(),
    dismissed: false,
  };
  savePendingTopup('user-a', topup);
  assert.deepEqual(readPendingTopup('user-a'), topup);
  assert.equal(readPendingTopup('user-b'), undefined);
  clearPendingTopup('user-a', 'another-request');
  assert.deepEqual(readPendingTopup('user-a'), topup);
  clearPendingTopup('user-a', topup.requestId);
  assert.equal(readPendingTopup('user-a'), undefined);
  for (const key of ['user-a', 'user-b']) savePendingTopup(key, topup);
  for (const key of saved.keys()) saved.set(key, '{broken');
  assert.equal(readPendingTopup('user-a'), undefined);
});

test('an unclear payment stays locked unless Checkout was dismissed, but not for ever', async () => {
  const { canStartOver, topupResult } =
    await import('../lib/advertise/pending-topup');
  assert.equal(topupResult('captured', false), 'added');
  assert.equal(topupResult('failed', false), 'failed');
  assert.equal(topupResult('awaiting', false), 'pending');
  assert.equal(topupResult('awaiting', true), 'closed');
  assert.equal(topupResult('pending', true), 'pending');
  const now = Date.now();
  assert.equal(canStartOver({ startedAt: now }, now), false);
  assert.equal(canStartOver({ startedAt: now - 16 * 60_000 }, now), true);
});

test('an older wallet response never replaces a newer one', async (t) => {
  const { createWalletLoader } =
    await import('../lib/advertise/ad-wallet-client');
  const answers: Array<(response: Response) => void> = [];
  t.mock.method(
    globalThis,
    'fetch',
    () => new Promise<Response>((resolve) => answers.push(resolve)),
  );
  const load = createWalletLoader();
  const older = load();
  const newer = load();
  answers[1](Response.json({ balancePaise: 200, entries: [] }));
  answers[0](Response.json({ balancePaise: 100, entries: [] }));
  assert.equal(await older, undefined);
  assert.deepEqual(await newer, {
    failed: false,
    wallet: { balancePaise: 200, entries: [] },
  });
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import Fastify from 'fastify';
import { VIEW_COST_PAISE } from '../lib/advertise/campaign-budget.js';
import { prisma, prismaRead } from '../src/db.js';
import {
  HOUSE_PROMO_SHARE,
  STOP_WORDS,
  pickEligibleCampaign,
  placeDirectAd,
  recordDirectAdEvent,
  tokenizeContext,
  type EligibleCampaignRow,
} from '../src/lib/ad-delivery-service.js';
import { registerDirectAdDeliveryRoutes } from '../src/routes/ad-delivery.js';

function mockProperty<T extends object, K extends keyof T>(
  t: test.TestContext,
  target: T,
  key: K,
  value: unknown,
) {
  const prevDesc = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, {
    value,
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (prevDesc) {
      Object.defineProperty(target, key, prevDesc);
    } else {
      Reflect.deleteProperty(target, key);
    }
  });
}

function makeCandidate(
  overrides: Partial<EligibleCampaignRow> & {
    creativeOverrides?: Record<string, unknown>;
  } = {},
): EligibleCampaignRow {
  const { creativeOverrides, ...rowOverrides } = overrides;
  return {
    id: randomUUID(),
    fundedPaise: BigInt(VIEW_COST_PAISE * 10),
    spentPaise: 0n,
    creative: {
      format: 'text',
      headline: 'SSC CGL Coaching Batch',
      description: 'Structured mock series and notes',
      businessName: 'Apex Academy',
      destinationUrl: 'https://example.test/landing',
      sizes: ['compact', 'wide'],
      hasArtwork: false,
      ...creativeOverrides,
    },
    ...rowOverrides,
  };
}

test('tokenizeContext handles non-strings, >200-char cap, punctuation, STOP_WORDS, and dedupe', () => {
  assert.deepEqual(tokenizeContext(null), []);
  assert.deepEqual(tokenizeContext(undefined), []);
  assert.deepEqual(tokenizeContext(12345), []);
  assert.deepEqual(tokenizeContext({ text: 'ssc' }), []);
  assert.ok(STOP_WORDS.has('india'));
  assert.ok(STOP_WORDS.has('exam'));

  assert.deepEqual(
    tokenizeContext(
      'SSC CGL 2026: Best Coaching & Mock Tests! ssc, cgl, india, exam, 2026',
    ),
    ['ssc', 'cgl', '2026', 'best', 'coaching'],
  );

  const longPrefix = `${'a'.repeat(198)}xy`;
  const overflow = `${longPrefix}zzzzz`;
  assert.deepEqual(tokenizeContext(overflow), [`${'a'.repeat(198)}xy`]);
});

test('pickEligibleCampaign filters by balance, hasArtwork, and https URL', () => {
  const lowBalance = makeCandidate({
    fundedPaise: BigInt(VIEW_COST_PAISE - 1),
    spentPaise: 0n,
  });
  const imageMissingArt = makeCandidate({
    creativeOverrides: { format: 'image', hasArtwork: false },
  });
  const httpUrl = makeCandidate({
    creativeOverrides: { destinationUrl: 'http://example.test/' },
  });
  const userinfoUrl = makeCandidate({
    creativeOverrides: { destinationUrl: 'https://user:pass@example.test/' },
  });
  const blankHeadline = makeCandidate({
    creativeOverrides: { headline: '   ' },
  });
  const valid = makeCandidate();

  const picked = pickEligibleCampaign([
    lowBalance,
    imageMissingArt,
    httpUrl,
    userinfoUrl,
    blankHeadline,
    valid,
  ]);
  assert.equal(picked?.id, valid.id);

  assert.equal(pickEligibleCampaign([lowBalance]), null);
});

test('pickEligibleCampaign prefers keyword overlap and falls back across size-matching when overlap is 0', (t) => {
  const ssc = makeCandidate({
    creativeOverrides: {
      headline: 'SSC CGL Tier 1 Batch',
      description: 'Quantitative aptitude preparation',
      businessName: 'Rankers Hub',
    },
  });
  const upsc = makeCandidate({
    creativeOverrides: {
      headline: 'UPSC Mains Mentorship',
      description: 'Answer writing evaluation',
      businessName: 'Civils Desk',
    },
  });

  for (let i = 0; i < 10; i++) {
    const picked = pickEligibleCampaign(
      [ssc, upsc],
      'UPSC civil services mains answer writing',
    );
    assert.equal(picked?.id, upsc.id);
  }

  t.mock.method(Math, 'random', () => 0);
  assert.equal(pickEligibleCampaign([ssc, upsc], 'railway'), ssc);
  t.mock.method(Math, 'random', () => 0.99);
  assert.equal(pickEligibleCampaign([ssc, upsc], 'railway'), upsc);
});

test('placeDirectAd returns media URL without base64 and returns null when ineligible or unissued', async (t) => {
  const campaignId = randomUUID();
  const deliveryId = randomUUID();
  const imageCampaign = makeCandidate({
    id: campaignId,
    creativeOverrides: {
      format: 'image',
      hasArtwork: true,
      sizes: ['tall'],
      headline: 'Railways ALP Prep',
      description: 'Daily practice sets',
      businessName: 'TrackPrep',
    },
  });

  let issuedData: { destinationUrl?: string; artworkFile?: string } | undefined;
  mockProperty(t, prismaRead, 'adCampaign', {
    findMany: async () => [imageCampaign],
  });
  mockProperty(
    t,
    prisma,
    '$transaction',
    async (
      fn: (tx: {
        $queryRaw: () => Promise<Array<{ id: string }>>;
        adDelivery: {
          create: (args: {
            data: { destinationUrl?: string; artworkFile?: string };
          }) => Promise<{ id: string; expiresAt: Date }>;
        };
      }) => Promise<unknown>,
    ) =>
      fn({
        $queryRaw: async () => [{ id: campaignId }],
        adDelivery: {
          create: async ({ data }) => {
            issuedData = data;
            return {
              id: deliveryId,
              expiresAt: new Date(Date.now() + 60_000),
            };
          },
        },
      }),
  );

  const placed = await placeDirectAd(
    'sidebar',
    'railways alp',
    undefined,
    () => 0.99,
  );
  assert.equal(issuedData?.destinationUrl, 'https://example.test/landing');
  assert.equal(issuedData?.artworkFile, 'artwork.json');
  assert.deepEqual(placed, {
    deliveryId,
    size: 'tall',
    imageUrl: `/api/ad-delivery/media/${campaignId}/tall?v=artwork.json`,
    headline: 'Railways ALP Prep',
    description: 'Daily practice sets',
    businessName: 'TrackPrep',
    destinationHostname: 'example.test',
  });

  // A campaign saved with only the tall size also serves in the other slots.
  const elsewhere = await placeDirectAd(
    'home-job',
    undefined,
    undefined,
    () => 0.99,
  );
  assert.equal(elsewhere?.size, 'compact');

  // Returns null when issueAdDelivery cannot lock an active funded campaign.
  mockProperty(
    t,
    prisma,
    '$transaction',
    async (
      fn: (tx: {
        $queryRaw: () => Promise<Array<{ id: string }>>;
      }) => Promise<unknown>,
    ) =>
      fn({
        $queryRaw: async () => [],
      }),
  );
  assert.equal(
    await placeDirectAd('sidebar', undefined, undefined, () => 0.99),
    null,
  );
});

test('placeDirectAd returns null for house promo rotation share without querying or billing', async (t) => {
  assert.equal(HOUSE_PROMO_SHARE, 0.25);
  let findManyCalls = 0;
  let txCalls = 0;

  mockProperty(t, prismaRead, 'adCampaign', {
    findMany: async () => {
      findManyCalls++;
      return [];
    },
  });
  mockProperty(t, prisma, '$transaction', async () => {
    txCalls++;
    return null;
  });

  const placed = await placeDirectAd('sidebar', 'ssc cgl', undefined, () => 0);
  assert.equal(placed, null);
  assert.equal(findManyCalls, 0);
  assert.equal(txCalls, 0);
});

test('recordDirectAdEvent omits destination when rejected and validates https destination for active/paused', async (t) => {
  const deliveryId = randomUUID();
  const campaignId = randomUUID();
  let findUniqueCalls = 0;

  mockProperty(t, prisma, 'adDelivery', {
    findUnique: async () => {
      findUniqueCalls++;
      return {
        destinationUrl: null,
        campaign: { creative: { destinationUrl: 'https://example.test/go' } },
      };
    },
  });

  // Rejected campaign: must NOT return destination or read creative.
  mockProperty(
    t,
    prisma,
    '$transaction',
    async (
      fn: (tx: {
        adDelivery: {
          findUnique: () => Promise<{ campaignId: string }>;
          findFirst: () => Promise<{
            id: string;
            campaignId: string;
            placement: string;
            expiresAt: Date;
            viewedAt: null;
            clickedAt: null;
          }>;
        };
        $queryRaw: () => Promise<
          Array<{
            authUserId: string;
            fundedPaise: bigint;
            spentPaise: bigint;
            deliveryState: string;
            deletedAt: Date | null;
          }>
        >;
      }) => Promise<unknown>,
    ) =>
      fn({
        adDelivery: {
          findUnique: async () => ({ campaignId }),
          findFirst: async () => ({
            id: deliveryId,
            campaignId,
            placement: 'sidebar',
            expiresAt: new Date(Date.now() + 60_000),
            viewedAt: null,
            clickedAt: null,
          }),
        },
        $queryRaw: async () => [
          {
            authUserId: randomUUID(),
            fundedPaise: 1000n,
            spentPaise: 0n,
            deliveryState: 'rejected',
            deletedAt: null,
          },
        ],
      }),
  );

  const rejected = await recordDirectAdEvent(deliveryId, 'click');
  assert.equal(rejected?.deliveryState, 'rejected');
  assert.equal(rejected?.destination, undefined);
  assert.equal(findUniqueCalls, 0);

  // Paused campaign: still resolves validated https destination.
  mockProperty(
    t,
    prisma,
    '$transaction',
    async (
      fn: (tx: {
        adDelivery: {
          findUnique: () => Promise<{ campaignId: string }>;
          findFirst: () => Promise<{
            id: string;
            campaignId: string;
            placement: string;
            expiresAt: Date;
            viewedAt: null;
            clickedAt: null;
          }>;
        };
        $queryRaw: () => Promise<
          Array<{
            authUserId: string;
            fundedPaise: bigint;
            spentPaise: bigint;
            deliveryState: string;
            deletedAt: Date | null;
          }>
        >;
      }) => Promise<unknown>,
    ) =>
      fn({
        adDelivery: {
          findUnique: async () => ({ campaignId }),
          findFirst: async () => ({
            id: deliveryId,
            campaignId,
            placement: 'sidebar',
            expiresAt: new Date(Date.now() + 60_000),
            viewedAt: null,
            clickedAt: null,
          }),
        },
        $queryRaw: async () => [
          {
            authUserId: randomUUID(),
            fundedPaise: 1000n,
            spentPaise: 0n,
            deliveryState: 'paused',
            deletedAt: null,
          },
        ],
      }),
  );

  const paused = await recordDirectAdEvent(deliveryId, 'click');
  assert.equal(paused?.deliveryState, 'paused');
  assert.equal(paused?.destination, 'https://example.test/go');
  assert.equal(findUniqueCalls, 1);

  // Non-https or credentialed URL is blocked.
  mockProperty(t, prisma, 'adDelivery', {
    findUnique: async () => ({
      destinationUrl: 'https://user:secret@example.test/go',
      campaign: { creative: {} },
    }),
  });
  const blocked = await recordDirectAdEvent(deliveryId, 'click');
  assert.equal(blocked?.destination, undefined);
});

test('registerDirectAdDeliveryRoutes enforces origin/referer, 0% skip, rate limits, views, and 410/303/404 clicks', async (t) => {
  const origin = 'https://hodivo.app';
  const app = Fastify();
  t.after(() => app.close());
  t.mock.method(Math, 'random', () => 0.01);

  const rejectedId = randomUUID();
  const pausedId = randomUUID();
  const activeId = randomUUID();
  const missingId = randomUUID();
  const seenCalls: string[] = [];

  registerDirectAdDeliveryRoutes(app, {
    origin,
    rateLimits: { placements: 3, views: 2, click: 10 },
    async place(placement, contextText) {
      return {
        deliveryId: activeId,
        size: 'compact',
        placement,
        contextText,
        imageUrl: null,
        headline: 'Direct Ad',
        description: '',
        businessName: 'Hodivo',
      };
    },
    async record(deliveryId, event) {
      seenCalls.push(`${event}:${deliveryId}`);
      if (deliveryId === rejectedId) {
        return {
          outcome: 'rejected',
          campaignId: randomUUID(),
          deliveryState: 'rejected',
          destination: 'https://should-never-leak.test/',
        };
      }
      if (deliveryId === pausedId) {
        return {
          outcome: 'rejected',
          campaignId: randomUUID(),
          deliveryState: 'paused',
          destination: 'https://example.test/paused',
        };
      }
      if (deliveryId === activeId) {
        return {
          outcome: event === 'view' ? 'counted' : 'duplicate',
          campaignId: randomUUID(),
          deliveryState: 'active',
          destination: 'https://example.test/active',
        };
      }
      return null;
    },
  });

  // Origin / Referer checks
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/ad-delivery/placements',
        headers: { origin: 'https://evil.test' },
        payload: { placement: 'sidebar' },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/ad-delivery/placements',
        headers: { referer: 'https://evil.test/page' },
        payload: { placement: 'sidebar' },
      })
    ).statusCode,
    403,
  );

  // Invalid placement -> 400
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/ad-delivery/placements',
        headers: { origin },
        payload: { placement: 'unknown-slot' },
      })
    ).statusCode,
    400,
  );

  // Valid placement -> 200 (0% skip even when Math.random is 0.01) + Referer fallback
  const ok1 = await app.inject({
    method: 'POST',
    url: '/api/ad-delivery/placements',
    headers: { origin },
    payload: { placement: 'sidebar', contextText: 'ssc cgl' },
  });
  assert.equal(ok1.statusCode, 200);
  assert.equal(ok1.headers['cache-control'], 'no-store');
  assert.equal(ok1.json().deliveryId, activeId);

  const ok2 = await app.inject({
    method: 'POST',
    url: '/api/ad-delivery/placements',
    headers: { referer: 'https://hodivo.app/jobs/123' },
    payload: { placement: 'paper-hub-promo' },
  });
  assert.equal(ok2.statusCode, 200);

  // 3rd placement request exceeds limit=2 -> 429 + retry-after
  const limited = await app.inject({
    method: 'POST',
    url: '/api/ad-delivery/placements',
    headers: { origin },
    payload: { placement: 'sidebar' },
  });
  assert.equal(limited.statusCode, 429);
  assert.ok(Number(limited.headers['retry-after']) >= 1);

  // Views batch deduplicates and maps statuses sequentially
  const viewsRes = await app.inject({
    method: 'POST',
    url: '/api/ad-delivery/views',
    headers: { origin },
    payload: { ids: [activeId, activeId, pausedId, missingId] },
  });
  assert.equal(viewsRes.statusCode, 200);
  assert.deepEqual(viewsRes.json(), {
    results: [
      { id: activeId, status: 'counted' },
      { id: pausedId, status: 'rejected' },
      { id: missingId, status: 'rejected' },
    ],
  });
  assert.deepEqual(seenCalls, [
    `view:${activeId}`,
    `view:${pausedId}`,
    `view:${missingId}`,
  ]);

  // Rejected click -> 410 Gone with NO location header
  const rejectedClick = await app.inject({
    method: 'POST',
    url: '/api/ad-delivery/click',
    headers: { origin },
    payload: { deliveryId: rejectedId },
  });
  assert.equal(rejectedClick.statusCode, 410);
  assert.equal(rejectedClick.headers.location, undefined);

  // Paused click -> 303 redirect
  const pausedClick = await app.inject({
    method: 'POST',
    url: '/api/ad-delivery/click',
    headers: { origin },
    payload: { deliveryId: pausedId },
  });
  assert.equal(pausedClick.statusCode, 303);
  assert.equal(pausedClick.headers.location, 'https://example.test/paused');

  // Form-encoded active click -> 303 redirect
  const formClick = await app.inject({
    method: 'POST',
    url: '/api/ad-delivery/click',
    headers: {
      origin,
      'content-type': 'application/x-www-form-urlencoded',
    },
    payload: `deliveryId=${activeId}`,
  });
  assert.equal(formClick.statusCode, 303);
  assert.equal(formClick.headers.location, 'https://example.test/active');

  // Missing delivery -> 404
  const missingClick = await app.inject({
    method: 'POST',
    url: '/api/ad-delivery/click',
    headers: { origin },
    payload: { deliveryId: missingId },
  });
  assert.equal(missingClick.statusCode, 404);
});

test('rotation gives neighbouring slots different ads and reshuffles by seed', () => {
  const ads = (count: number) =>
    Array.from({ length: count }, () => makeCandidate({}));
  const at = (
    rows: ReturnType<typeof ads>,
    seed: number,
    row: number,
    column: number,
  ) => pickEligibleCampaign(rows, undefined, { seed, row, column })?.id;
  for (const count of [2, 3, 4, 100]) {
    const rows = ads(count);
    for (let row = 0; row < 8; row++)
      for (let column = 0; column < 3; column++) {
        const here = at(rows, 7, row, column);
        assert.notEqual(here, at(rows, 7, row + 1, column), `below, ${count}`);
        if (column < 2)
          assert.notEqual(
            here,
            at(rows, 7, row, column + 1),
            `beside, ${count}`,
          );
      }
  }
  const rows = ads(2);
  const firsts = new Set(
    Array.from({ length: 40 }, (_, seed) => at(rows, seed, 0, 0)),
  );
  assert.equal(firsts.size, 2);
});

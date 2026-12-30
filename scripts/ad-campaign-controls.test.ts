import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { prisma, prismaRead } from '../src/db.js';
import { writeAdArtwork } from '../src/lib/ad-artwork.js';
import type { LockedCampaignRow } from '../src/lib/ad-campaign-reservation.js';
import { registerAdCampaignRoutes } from '../src/routes/ad-campaigns.js';
import { registerAdminAdCampaignRoutes } from '../src/routes/admin-ad-campaigns.js';

const VALID_JPEG = `data:image/jpeg;base64,${Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9,
]).toString('base64')}`;
const ORIGIN = 'https://hodivo.app';

function withEnv(
  t: test.TestContext,
  overrides: Record<string, string | undefined>,
) {
  for (const [key, value] of Object.entries(overrides)) {
    const previous = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
}

function createFakeAuth(
  sessionUser: {
    id: string;
    email: string;
    emailVerified: boolean;
    name?: string;
  } | null,
  baseURL = ORIGIN,
): AppAuth {
  return {
    options: { baseURL },
    api: {
      getSession: async () => {
        if (!sessionUser) return null;
        return {
          session: {
            id: 'sess-test-1',
            userId: sessionUser.id,
            expiresAt: new Date(Date.now() + 3_600_000),
          },
          user: {
            id: sessionUser.id,
            email: sessionUser.email,
            emailVerified: sessionUser.emailVerified,
            name: sessionUser.name ?? 'Test User',
          },
        };
      },
    },
  } as unknown as AppAuth;
}

function mockPrismaReadAdCampaign(t: test.TestContext, mock: unknown) {
  const prevDesc = Object.getOwnPropertyDescriptor(prismaRead, 'adCampaign');
  Object.defineProperty(prismaRead, 'adCampaign', {
    value: mock,
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (prevDesc) {
      Object.defineProperty(prismaRead, 'adCampaign', prevDesc);
    } else {
      Reflect.deleteProperty(prismaRead, 'adCampaign');
    }
  });
}

function mockPrismaTransaction(
  t: test.TestContext,
  getLockedRow: () => LockedCampaignRow | undefined,
  options: { paymentOrderExists?: boolean } = {},
) {
  const updates: Array<Record<string, unknown>> = [];

  const fakeTx = {
    $queryRaw: async () => {
      const row = getLockedRow();
      return row ? [row] : [];
    },
    adCampaignPaymentOrder: {
      findUnique: async () =>
        options.paymentOrderExists ? { id: randomUUID() } : null,
    },
    adCampaign: {
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        updates.push(data);
        const row = getLockedRow() ?? {
          authUserId: 'owner-1',
          budgetPaise: 10000n,
          fundedPaise: 0n,
          spentPaise: 0n,
          razorpayOrderId: null,
          deliveryState: 'active',
          pausedAt: null,
          deletedAt: null,
        };
        return {
          id: where.id,
          draftId: randomUUID(),
          creative: { headline: 'Control test ad' },
          budgetPaise: row.budgetPaise,
          fundedPaise: row.fundedPaise,
          spentPaise: row.spentPaise,
          qualifiedViews: 0,
          qualifiedClicks: 0,
          razorpayOrderId: row.razorpayOrderId,
          paymentOrder: null,
          deliveryState:
            (data.deliveryState as string | undefined) ?? row.deliveryState,
          pausedAt:
            'pausedAt' in data ? (data.pausedAt as Date | null) : row.pausedAt,
          rejectedReason:
            'rejectedReason' in data
              ? (data.rejectedReason as string | null)
              : null,
        };
      },
    },
    syncOutbox: {
      create: async ({ data }: { data: Record<string, unknown> }) => data,
    },
  };

  const prevDesc = Object.getOwnPropertyDescriptor(prisma, '$transaction');
  Object.defineProperty(prisma, '$transaction', {
    value: async (fn: (tx: typeof fakeTx) => Promise<unknown>) => fn(fakeTx),
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (prevDesc) Object.defineProperty(prisma, '$transaction', prevDesc);
    else Reflect.deleteProperty(prisma, '$transaction');
  });

  return { updates };
}

function makeLockedRow(
  overrides: Partial<LockedCampaignRow> = {},
): LockedCampaignRow {
  return {
    authUserId: 'owner-1',
    budgetPaise: 10000n,
    fundedPaise: 0n,
    spentPaise: 0n,
    razorpayOrderId: null,
    deliveryState: 'active',
    pausedAt: null,
    deletedAt: null,
    imageRemoved: false,
    ...overrides,
  };
}

test('Owner POST /api/ad-campaigns/:id/pause enforces auth, origin, 404, 409, and 200', async (t) => {
  withEnv(t, { NODE_ENV: 'development', HODIVO_LOCAL_AUTH: '1' });
  const campaignId = randomUUID();

  // 401 when signed out
  const unauthApp = Fastify();
  t.after(() => unauthApp.close());
  registerAdCampaignRoutes(unauthApp, createFakeAuth(null));
  const unauthRes = await unauthApp.inject({
    method: 'POST',
    url: `/api/ad-campaigns/${campaignId}/pause`,
    headers: { origin: ORIGIN },
  });
  assert.equal(unauthRes.statusCode, 401);

  // 403 on bad origin
  const ownerAuth = createFakeAuth({
    id: 'owner-1',
    email: 'owner@example.com',
    emailVerified: true,
  });
  const app = Fastify();
  t.after(() => app.close());
  registerAdCampaignRoutes(app, ownerAuth);

  const badOriginRes = await app.inject({
    method: 'POST',
    url: `/api/ad-campaigns/${campaignId}/pause`,
    headers: { origin: 'https://evil.example' },
  });
  assert.equal(badOriginRes.statusCode, 403);

  // 404 on malformed UUID
  const badUuidRes = await app.inject({
    method: 'POST',
    url: '/api/ad-campaigns/not-a-uuid/pause',
    headers: { origin: ORIGIN },
  });
  assert.equal(badUuidRes.statusCode, 404);

  // 404 when advertiser feature is disabled in production
  const disabledApp = Fastify();
  t.after(() => disabledApp.close());
  withEnv(t, { NODE_ENV: 'production', HODIVO_LOCAL_AUTH: undefined });
  registerAdCampaignRoutes(disabledApp, ownerAuth);
  const disabledRes = await disabledApp.inject({
    method: 'POST',
    url: `/api/ad-campaigns/${campaignId}/pause`,
    headers: { origin: ORIGIN },
  });
  assert.equal(disabledRes.statusCode, 404);

  // Restore local advertiser for conflict & success tests
  withEnv(t, { NODE_ENV: 'development', HODIVO_LOCAL_AUTH: '1' });

  let lockedRow: LockedCampaignRow = makeLockedRow({ deliveryState: 'paused' });
  mockPrismaTransaction(t, () => lockedRow);

  // 409 when already paused
  const conflictRes = await app.inject({
    method: 'POST',
    url: `/api/ad-campaigns/${campaignId}/pause`,
    headers: { origin: ORIGIN },
  });
  assert.equal(conflictRes.statusCode, 409);

  // 200 when active
  lockedRow = makeLockedRow({ deliveryState: 'active' });
  const okRes = await app.inject({
    method: 'POST',
    url: `/api/ad-campaigns/${campaignId}/pause`,
    headers: { origin: ORIGIN },
  });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.json().deliveryState, 'paused');
  assert.ok(okRes.json().pausedAt);
});

test('Owner POST /api/ad-campaigns/:id/resume enforces 409 on active/rejected and 200 on paused', async (t) => {
  withEnv(t, { NODE_ENV: 'development', HODIVO_LOCAL_AUTH: '1' });
  const campaignId = randomUUID();
  const app = Fastify();
  t.after(() => app.close());
  registerAdCampaignRoutes(
    app,
    createFakeAuth({
      id: 'owner-1',
      email: 'owner@example.com',
      emailVerified: true,
    }),
  );

  let lockedRow: LockedCampaignRow = makeLockedRow({ deliveryState: 'active' });
  mockPrismaTransaction(t, () => lockedRow);

  const activeRes = await app.inject({
    method: 'POST',
    url: `/api/ad-campaigns/${campaignId}/resume`,
    headers: { origin: ORIGIN },
  });
  assert.equal(activeRes.statusCode, 409);

  lockedRow = makeLockedRow({ deliveryState: 'rejected' });
  const rejectedRes = await app.inject({
    method: 'POST',
    url: `/api/ad-campaigns/${campaignId}/resume`,
    headers: { origin: ORIGIN },
  });
  assert.equal(rejectedRes.statusCode, 409);

  lockedRow = makeLockedRow({
    deliveryState: 'paused',
    pausedAt: new Date('2026-12-24T10:00:00.000Z'),
  });
  const okRes = await app.inject({
    method: 'POST',
    url: `/api/ad-campaigns/${campaignId}/resume`,
    headers: { origin: ORIGIN },
  });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.json().deliveryState, 'active');
  assert.equal(okRes.json().pausedAt, null);
});

test('Owner DELETE /api/ad-campaigns/:id blocks funded delete with 409 and deletes unpaid with 200', async (t) => {
  withEnv(t, { NODE_ENV: 'development', HODIVO_LOCAL_AUTH: '1' });
  const campaignId = randomUUID();
  const app = Fastify();
  t.after(() => app.close());
  registerAdCampaignRoutes(
    app,
    createFakeAuth({
      id: 'owner-1',
      email: 'owner@example.com',
      emailVerified: true,
    }),
  );

  let lockedRow: LockedCampaignRow = makeLockedRow({
    fundedPaise: 5000n,
    spentPaise: 1000n,
  });
  mockPrismaTransaction(t, () => lockedRow);

  const blockedRes = await app.inject({
    method: 'DELETE',
    url: `/api/ad-campaigns/${campaignId}`,
    headers: { origin: ORIGIN },
  });
  assert.equal(blockedRes.statusCode, 409);
  assert.equal(
    blockedRes.json().error,
    'Pause this campaign instead; deleting funded campaigns unlocks with wallet support.',
  );

  lockedRow = makeLockedRow({ fundedPaise: 0n, spentPaise: 0n });
  const okRes = await app.inject({
    method: 'DELETE',
    url: `/api/ad-campaigns/${campaignId}`,
    headers: { origin: ORIGIN },
  });
  assert.equal(okRes.statusCode, 200);
  assert.deepEqual(okRes.json(), { deletedId: campaignId });
});

test('Owner DELETE /api/ad-campaigns/:id blocks delete with 409 when payment order exists even if fundedPaise=0 and spentPaise=0', async (t) => {
  withEnv(t, { NODE_ENV: 'development', HODIVO_LOCAL_AUTH: '1' });
  const campaignId = randomUUID();
  const app = Fastify();
  t.after(() => app.close());
  registerAdCampaignRoutes(
    app,
    createFakeAuth({
      id: 'owner-1',
      email: 'owner@example.com',
      emailVerified: true,
    }),
  );

  const lockedRow = makeLockedRow({ fundedPaise: 0n, spentPaise: 0n });
  mockPrismaTransaction(t, () => lockedRow, { paymentOrderExists: true });

  const blockedRes = await app.inject({
    method: 'DELETE',
    url: `/api/ad-campaigns/${campaignId}`,
    headers: { origin: ORIGIN },
  });
  assert.equal(blockedRes.statusCode, 409);
  assert.equal(
    blockedRes.json().error,
    'Pause this campaign instead; deleting funded campaigns unlocks with wallet support.',
  );
});

test('Admin GET /api/admin/ad-campaigns enforces operator auth, pagination validation, and returns ownerEmail + rejectedAt', async (t) => {
  const operatorEnv = {
    APTUS_REVIEW_OPERATOR_EMAILS: 'mod@hodivo.app',
  };

  // 401 when unauthenticated
  const unauthApp = Fastify();
  t.after(() => unauthApp.close());
  registerAdminAdCampaignRoutes(unauthApp, createFakeAuth(null), operatorEnv);
  assert.equal(
    (
      await unauthApp.inject({
        method: 'GET',
        url: '/api/admin/ad-campaigns',
      })
    ).statusCode,
    401,
  );

  // 403 when signed in as non-operator
  const nonOpApp = Fastify();
  t.after(() => nonOpApp.close());
  registerAdminAdCampaignRoutes(
    nonOpApp,
    createFakeAuth({
      id: 'user-1',
      email: 'user@example.com',
      emailVerified: true,
    }),
    operatorEnv,
  );
  assert.equal(
    (
      await nonOpApp.inject({
        method: 'GET',
        url: '/api/admin/ad-campaigns',
      })
    ).statusCode,
    403,
  );

  // Operator app
  const opApp = Fastify();
  t.after(() => opApp.close());
  registerAdminAdCampaignRoutes(
    opApp,
    createFakeAuth({
      id: 'op-1',
      email: 'mod@hodivo.app',
      emailVerified: true,
    }),
    operatorEnv,
  );

  // 400 invalid pagination params
  for (const query of [
    '?limit=0',
    '?limit=101',
    '?limit=10abc',
    '?offset=-1',
    '?offset=1.5',
    '?offset=2147483648',
  ]) {
    const badPageRes = await opApp.inject({
      method: 'GET',
      url: `/api/admin/ad-campaigns${query}`,
    });
    assert.equal(badPageRes.statusCode, 400);
  }

  const rejectedAt = new Date('2026-12-24T12:00:00.000Z');
  const campaignId = randomUUID();
  mockPrismaReadAdCampaign(t, {
    findMany: async () => [
      {
        id: campaignId,
        draftId: randomUUID(),
        budgetPaise: 10000n,
        fundedPaise: 0n,
        spentPaise: 0n,
        qualifiedViews: 0,
        qualifiedClicks: 0,
        deliveryState: 'rejected',
        pausedAt: null,
        rejectedAt,
        rejectedReason: 'Policy violation',
        razorpayOrderId: null,
        paymentOrder: null,
        authUser: { email: 'advertiser@example.com' },
        creative: {
          format: 'text',
          headline: 'Moderation item',
          description: 'Desc',
          businessName: 'Biz',
          destinationUrl: 'https://hodivo.app',
          sizes: ['compact'],
          hasArtwork: false,
        },
      },
    ],
    count: async () => 1,
  });

  const okRes = await opApp.inject({
    method: 'GET',
    url: '/api/admin/ad-campaigns?limit=10&offset=0',
  });
  assert.equal(okRes.statusCode, 200);
  const body = okRes.json();
  assert.equal(body.total, 1);
  assert.equal(body.limit, 10);
  assert.equal(body.offset, 0);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].id, campaignId);
  assert.equal(body.items[0].ownerEmail, 'advertiser@example.com');
  assert.equal(body.items[0].rejectedAt, rejectedAt.toISOString());
  assert.equal(body.items[0].rejectedReason, 'Policy violation');

  const maxOffsetRes = await opApp.inject({
    method: 'GET',
    url: '/api/admin/ad-campaigns?offset=2147483647',
  });
  assert.equal(maxOffsetRes.statusCode, 200);
});

test('Admin GET /api/admin/ad-campaigns/:id/artwork/:size enforces 403 non-operator, 404 bad size/UUID, and 200 JPEG', async (t) => {
  withEnv(t, {
    AD_ARTWORK_R2_BUCKET: undefined,
    AD_ARTWORK_R2_ACCESS_KEY_ID: undefined,
    AD_ARTWORK_R2_SECRET_ACCESS_KEY: undefined,
  });
  const operatorEnv = {
    APTUS_REVIEW_OPERATOR_EMAILS: 'mod@hodivo.app',
  };
  const owner = `admin-art-owner-${randomUUID()}`;
  const campaignId = randomUUID();
  const ownerHash = createHash('sha256').update(owner).digest('hex');
  t.after(async () => {
    await rm(join(tmpdir(), 'hodivo-local-campaign-artwork', ownerHash), {
      recursive: true,
      force: true,
    });
  });
  await writeAdArtwork(
    'campaign',
    owner,
    campaignId,
    'artwork.json',
    JSON.stringify({ tall: VALID_JPEG }),
  );

  // 403 for non-operator
  const nonOpApp = Fastify();
  t.after(() => nonOpApp.close());
  registerAdminAdCampaignRoutes(
    nonOpApp,
    createFakeAuth({
      id: 'user-1',
      email: 'user@example.com',
      emailVerified: true,
    }),
    operatorEnv,
  );
  assert.equal(
    (
      await nonOpApp.inject({
        method: 'GET',
        url: `/api/admin/ad-campaigns/${campaignId}/artwork/tall`,
      })
    ).statusCode,
    403,
  );

  // Operator app
  const opApp = Fastify();
  t.after(() => opApp.close());
  registerAdminAdCampaignRoutes(
    opApp,
    createFakeAuth({
      id: 'op-1',
      email: 'mod@hodivo.app',
      emailVerified: true,
    }),
    operatorEnv,
  );

  mockPrismaReadAdCampaign(t, {
    findFirst: async ({ where }: { where: { id: string } }) =>
      where.id === campaignId
        ? { authUserId: owner, creative: { hasArtwork: true } }
        : null,
  });

  assert.equal(
    (
      await opApp.inject({
        method: 'GET',
        url: '/api/admin/ad-campaigns/not-a-uuid/artwork/tall',
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await opApp.inject({
        method: 'GET',
        url: `/api/admin/ad-campaigns/${campaignId}/artwork/invalid-size`,
      })
    ).statusCode,
    404,
  );

  const okRes = await opApp.inject({
    method: 'GET',
    url: `/api/admin/ad-campaigns/${campaignId}/artwork/tall`,
  });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.headers['content-type'], 'image/jpeg');
  assert.equal(okRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(okRes.headers['cache-control'], 'private, no-store');
  assert.equal(okRes.rawPayload[0], 0xff);
  assert.equal(okRes.rawPayload[1], 0xd8);
});

test('Admin POST /api/admin/ad-campaigns/:id/reject enforces origin, operator, body/reason validation, 409, and 200', async (t) => {
  const operatorEnv = {
    APTUS_REVIEW_OPERATOR_EMAILS: 'mod@hodivo.app',
  };
  const campaignId = randomUUID();

  // 403 non-operator
  const nonOpApp = Fastify();
  t.after(() => nonOpApp.close());
  registerAdminAdCampaignRoutes(
    nonOpApp,
    createFakeAuth({
      id: 'user-1',
      email: 'user@example.com',
      emailVerified: true,
    }),
    operatorEnv,
  );
  assert.equal(
    (
      await nonOpApp.inject({
        method: 'POST',
        url: `/api/admin/ad-campaigns/${campaignId}/reject`,
        headers: { origin: ORIGIN },
      })
    ).statusCode,
    403,
  );

  const opApp = Fastify();
  t.after(() => opApp.close());
  registerAdminAdCampaignRoutes(
    opApp,
    createFakeAuth({
      id: 'op-1',
      email: 'mod@hodivo.app',
      emailVerified: true,
    }),
    operatorEnv,
  );

  // 403 bad origin
  assert.equal(
    (
      await opApp.inject({
        method: 'POST',
        url: `/api/admin/ad-campaigns/${campaignId}/reject`,
        headers: { origin: 'https://evil.example' },
      })
    ).statusCode,
    403,
  );

  // 400 non-object body (array)
  const arrayBodyRes = await opApp.inject({
    method: 'POST',
    url: `/api/admin/ad-campaigns/${campaignId}/reject`,
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    payload: JSON.stringify(['not-an-object']),
  });
  assert.equal(arrayBodyRes.statusCode, 400);

  // 400 >300-char reason
  const longReasonRes = await opApp.inject({
    method: 'POST',
    url: `/api/admin/ad-campaigns/${campaignId}/reject`,
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    payload: JSON.stringify({ reason: 'x'.repeat(301) }),
  });
  assert.equal(longReasonRes.statusCode, 400);
  assert.match(longReasonRes.json().error, /300 characters/);

  let lockedRow: LockedCampaignRow = makeLockedRow({
    deliveryState: 'rejected',
  });
  mockPrismaTransaction(t, () => lockedRow);

  // 409 already rejected
  const conflictRes = await opApp.inject({
    method: 'POST',
    url: `/api/admin/ad-campaigns/${campaignId}/reject`,
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    payload: JSON.stringify({ reason: 'Spam' }),
  });
  assert.equal(conflictRes.statusCode, 409);

  // 200 success
  lockedRow = makeLockedRow({ deliveryState: 'active' });
  const okRes = await opApp.inject({
    method: 'POST',
    url: `/api/admin/ad-campaigns/${campaignId}/reject`,
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    payload: JSON.stringify({ reason: '  Disallowed destination  ' }),
  });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.json().deliveryState, 'rejected');
  assert.equal(okRes.json().rejectedReason, 'Disallowed destination');
});

test('Admin POST /api/admin/ad-campaigns/:id/restore enforces 409 when not rejected and 200 when rejected', async (t) => {
  const operatorEnv = {
    APTUS_REVIEW_OPERATOR_EMAILS: 'mod@hodivo.app',
  };
  const campaignId = randomUUID();
  const opApp = Fastify();
  t.after(() => opApp.close());
  registerAdminAdCampaignRoutes(
    opApp,
    createFakeAuth({
      id: 'op-1',
      email: 'mod@hodivo.app',
      emailVerified: true,
    }),
    operatorEnv,
  );

  let lockedRow: LockedCampaignRow = makeLockedRow({ deliveryState: 'active' });
  mockPrismaTransaction(t, () => lockedRow);

  const conflictRes = await opApp.inject({
    method: 'POST',
    url: `/api/admin/ad-campaigns/${campaignId}/restore`,
    headers: { origin: ORIGIN },
  });
  assert.equal(conflictRes.statusCode, 409);

  lockedRow = makeLockedRow({ deliveryState: 'rejected' });
  const okRes = await opApp.inject({
    method: 'POST',
    url: `/api/admin/ad-campaigns/${campaignId}/restore`,
    headers: { origin: ORIGIN },
  });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.json().deliveryState, 'paused');
  assert.equal(okRes.json().rejectedReason, null);
});

import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { prisma, prismaRead } from '../src/db.js';
import {
  adArtworkPrefix,
  readAdDraftArtwork,
  removeAdArtworkRevision,
  writeAdArtwork,
} from '../src/lib/ad-artwork.js';
import { decodeJpegDataUrl, parseAdDraft } from '../src/lib/ad-draft.js';
import { AD_IMAGE_LIMIT_KB } from '../lib/advertise/ad-sizes.js';
import { registerAdDraftRoutes } from '../src/routes/ad-drafts.js';

const VALID_JPEG = `data:image/jpeg;base64,${Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9,
]).toString('base64')}`;

const ENV_KEYS = [
  'NODE_ENV',
  'HODIVO_LOCAL_AUTH',
  'AD_DRAFTS_ENABLED',
  'AD_ARTWORK_R2_BUCKET',
  'AD_ARTWORK_R2_ACCESS_KEY_ID',
  'AD_ARTWORK_R2_SECRET_ACCESS_KEY',
  'R2_ENDPOINT',
  'R2_ACCOUNT_ID',
  'R2_BUCKET',
] as const;

const VALID_R2 = {
  AD_ARTWORK_R2_BUCKET: 'private-artwork',
  AD_ARTWORK_R2_ACCESS_KEY_ID: 'fake-id',
  AD_ARTWORK_R2_SECRET_ACCESS_KEY: 'fake-secret',
  R2_ENDPOINT: 'https://r2.example.test',
};

function withEnv(t: TestContext, values: Record<string, string | undefined>) {
  const snapshot = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    snapshot.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of snapshot) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function fakeAuth(userId: string, origin: string): AppAuth {
  return {
    options: { baseURL: origin },
    api: {
      async getSession() {
        return {
          user: { id: userId },
          session: { expiresAt: new Date(Date.now() + 60_000) },
        };
      },
    },
  } as unknown as AppAuth;
}

function stubProp<T extends object, K extends keyof T>(
  t: TestContext,
  target: T,
  key: K,
  value: T[K],
) {
  const original = target[key];
  Object.defineProperty(target, key, { configurable: true, value });
  t.after(() => {
    Object.defineProperty(target, key, { configurable: true, value: original });
  });
}

const draft = {
  format: 'text',
  headline: ' Practice test ',
  destinationUrl: 'https://example.com/practice',
  description: '',
  businessName: '',
  sizes: ['tall'],
  artwork: {},
};

test('validates and normalizes a text ad', () => {
  assert.deepEqual(parseAdDraft(draft), {
    ...draft,
    headline: 'Practice test',
  });
});

test('rejects invalid destinations, sizes, and mismatched artwork', () => {
  for (const change of [
    { destinationUrl: 'http://example.com' },
    { destinationUrl: 'https://person:secret@example.com' },
    { sizes: [] },
    { sizes: ['tall', 'tall'] },
    { sizes: ['other'] },
    { format: 'image' },
    { artwork: { tall: 'arbitrary data' } },
    { format: 'image', artwork: { tall: 'data:image/jpeg;base64,PHN2Zz4=' } },
    { authUserId: 'another-account' },
  ]) {
    assert.equal(parseAdDraft({ ...draft, ...change }), null);
  }
});

test('removeAdArtworkRevision deletes only the targeted revision and rejects invalid UUID', async (t) => {
  withEnv(t, { NODE_ENV: 'development', HODIVO_LOCAL_AUTH: '1' });
  const owner = 'user-rev-local';
  const draftId = '11111111-1111-4111-8111-111111111111';
  const rev1 = '22222222-2222-4222-8222-222222222222';
  const rev2 = '33333333-3333-4333-8333-333333333333';

  await assert.rejects(
    () => removeAdArtworkRevision('draft', owner, draftId, 'not-a-uuid'),
    /Invalid artwork revision\./,
  );

  await writeAdArtwork('draft', owner, draftId, rev1, '{"tall":"one"}');
  await writeAdArtwork('draft', owner, draftId, rev2, '{"tall":"two"}');

  await removeAdArtworkRevision('draft', owner, draftId, rev1);
  assert.equal(
    await readAdDraftArtwork(owner, draftId, rev2),
    '{"tall":"two"}',
  );
  await assert.rejects(() => readAdDraftArtwork(owner, draftId, rev1));
  await removeAdArtworkRevision('draft', owner, draftId, rev2);
});

test('removeAdArtworkRevision in R2 mode deletes only the targeted key and ignores 404', async (t) => {
  withEnv(t, {
    NODE_ENV: 'production',
    AD_DRAFTS_ENABLED: '1',
    ...VALID_R2,
    R2_BUCKET: 'public-papers',
  });
  const owner = 'user-rev-r2';
  const draftId = '11111111-1111-4111-8111-111111111111';
  const rev1 = '22222222-2222-4222-8222-222222222222';
  const rev2 = '33333333-3333-4333-8333-333333333333';
  const prefix = adArtworkPrefix('draft', owner, draftId);
  const store = new Map<string, string>([
    [prefix + rev1, '{"tall":"one"}'],
    [prefix + rev2, '{"tall":"two"}'],
  ]);
  const deletedUrls: string[] = [];

  stubProp(t, globalThis, 'fetch', (async (input: RequestInfo | URL, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const key = new URL(url).pathname.replace(/^\/[^/]+\//, '');
    if (init?.method === 'DELETE') {
      deletedUrls.push(key);
      const existed = store.delete(key);
      return new Response(null, { status: existed ? 204 : 404 });
    }
    return new Response(null, { status: 500 });
  }) as typeof fetch);

  await removeAdArtworkRevision('draft', owner, draftId, rev1);
  assert.deepEqual(deletedUrls, [prefix + rev1]);
  assert.equal(store.has(prefix + rev1), false);
  assert.equal(store.has(prefix + rev2), true);

  // Removing a missing revision (404) does not throw.
  await removeAdArtworkRevision('draft', owner, draftId, rev1);
});

test('persistAdDraft throws when fetching upload.url returns non-ok', async (t) => {
  stubProp(t, globalThis, 'fetch', (async () => {
    return new Response(null, { status: 404 });
  }) as typeof fetch);

  const clientModuleUrl = new URL(
    '../lib/advertise/ad-draft-client.ts',
    import.meta.url,
  ).href;
  const { persistAdDraft } = (await import(clientModuleUrl)) as {
    persistAdDraft: (
      id: string,
      creative: {
        format: 'image' | 'text';
        headline: string;
        destinationUrl: string;
        description: string;
        businessName: string;
        sizes: Array<'tall' | 'compact' | 'wide'>;
      },
      uploads: Record<
        'tall' | 'compact' | 'wide',
        { url: string; name: string } | null
      >,
    ) => Promise<void>;
  };

  await assert.rejects(
    () =>
      persistAdDraft(
        '11111111-1111-4111-8111-111111111111',
        {
          format: 'image',
          headline: 'Test ad',
          destinationUrl: 'https://example.com',
          description: '',
          businessName: '',
          sizes: ['tall'],
        },
        {
          tall: { url: 'blob:https://example.test/missing', name: 'ad.jpg' },
          compact: null,
          wide: null,
        },
      ),
    /Could not read the selected image\./,
  );
});

test('PUT /api/ad-drafts/:draftId returns 503 and skips DB when R2 stage write fails', async (t) => {
  withEnv(t, {
    NODE_ENV: 'production',
    AD_DRAFTS_ENABLED: '1',
    ...VALID_R2,
    R2_BUCKET: 'public-papers',
  });

  let txCalled = false;
  stubProp(t, prisma, 'adDraft', {
    findUnique: async () => null,
  } as unknown as typeof prisma.adDraft);
  stubProp(t, prisma, '$transaction', (async () => {
    txCalled = true;
    return 'saved';
  }) as unknown as typeof prisma.$transaction);
  stubProp(t, globalThis, 'fetch', (async () => {
    return new Response('R2 unavailable', { status: 503 });
  }) as typeof fetch);

  const origin = 'https://hodivo.app';
  const app = Fastify();
  t.after(() => app.close());
  registerAdDraftRoutes(app, fakeAuth('user-1', origin));

  const res = await app.inject({
    method: 'PUT',
    url: '/api/ad-drafts/11111111-1111-4111-8111-111111111111',
    headers: { origin },
    payload: {
      ...draft,
      format: 'image',
      artwork: { tall: VALID_JPEG },
    },
  });

  assert.equal(res.statusCode, 503);
  assert.equal(txCalled, false);
});

test('PUT /api/ad-drafts/:draftId returns 409 and cleans up only its staged revision on overlapping save', async (t) => {
  withEnv(t, {
    NODE_ENV: 'production',
    AD_DRAFTS_ENABLED: '1',
    ...VALID_R2,
    R2_BUCKET: 'public-papers',
  });

  const owner = 'user-1';
  const draftId = '11111111-1111-4111-8111-111111111111';
  const committedRev = '22222222-2222-4222-8222-222222222222';
  const prefix = adArtworkPrefix('draft', owner, draftId);
  const store = new Map<string, string>([
    [prefix + committedRev, JSON.stringify({ tall: VALID_JPEG })],
  ]);

  stubProp(t, globalThis, 'fetch', (async (input: RequestInfo | URL, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const key = new URL(url).pathname.replace(/^\/[^/]+\//, '');
    if (init?.method === 'PUT') {
      store.set(key, String(init.body ?? ''));
      return new Response(null, { status: 200 });
    }
    if (init?.method === 'DELETE') {
      const existed = store.delete(key);
      return new Response(null, { status: existed ? 204 : 404 });
    }
    return new Response(null, { status: 500 });
  }) as typeof fetch);

  // Relative to now: drafts expire after a few days, so fixed dates turn this into a 404.
  const initialUpdatedAt = new Date(Date.now() - 2 * 86_400_000);
  const newerUpdatedAt = new Date(Date.now() - 86_400_000);

  stubProp(t, prisma, 'adDraft', {
    findUnique: async () => ({
      creative: { ...draft, format: 'image', artworkKey: committedRev },
      updatedAt: initialUpdatedAt,
      submittedAt: null,
      artworkRemovedAt: null,
    }),
  } as unknown as typeof prisma.adDraft);

  stubProp(t, prisma, '$transaction', (async (
    fn: (tx: unknown) => Promise<unknown>,
  ) => {
    const tx = {
      adDraft: {
        updateMany: async () => ({ count: 0 }),
        findUnique: async () => ({
          updatedAt: newerUpdatedAt,
          submittedAt: null,
          artworkRemovedAt: null,
        }),
      },
    };
    return fn(tx);
  }) as unknown as typeof prisma.$transaction);

  const origin = 'https://hodivo.app';
  const app = Fastify();
  t.after(() => app.close());
  registerAdDraftRoutes(app, fakeAuth(owner, origin));

  const res = await app.inject({
    method: 'PUT',
    url: `/api/ad-drafts/${draftId}`,
    headers: { origin },
    payload: {
      ...draft,
      format: 'image',
      artwork: { tall: VALID_JPEG },
    },
  });

  assert.equal(res.statusCode, 409);
  assert.deepEqual([...store.keys()], [prefix + committedRev]);
});

test('PUT /api/ad-drafts/:draftId cleans up staged revision on tx failure when primary does not reference it', async (t) => {
  withEnv(t, {
    NODE_ENV: 'production',
    AD_DRAFTS_ENABLED: '1',
    ...VALID_R2,
    R2_BUCKET: 'public-papers',
  });

  const owner = 'user-1';
  const draftId = '11111111-1111-4111-8111-111111111111';
  const committedRev = '22222222-2222-4222-8222-222222222222';
  const prefix = adArtworkPrefix('draft', owner, draftId);
  const store = new Map<string, string>([
    [prefix + committedRev, JSON.stringify({ tall: VALID_JPEG })],
  ]);

  stubProp(t, globalThis, 'fetch', (async (input: RequestInfo | URL, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const key = new URL(url).pathname.replace(/^\/[^/]+\//, '');
    if (init?.method === 'PUT') {
      store.set(key, String(init.body ?? ''));
      return new Response(null, { status: 200 });
    }
    if (init?.method === 'DELETE') {
      const existed = store.delete(key);
      return new Response(null, { status: existed ? 204 : 404 });
    }
    return new Response(null, { status: 500 });
  }) as typeof fetch);

  stubProp(t, prisma, 'adDraft', {
    findUnique: async () => ({
      creative: { ...draft, format: 'image', artworkKey: committedRev },
      updatedAt: new Date(),
      submittedAt: null,
      artworkRemovedAt: null,
    }),
  } as unknown as typeof prisma.adDraft);

  stubProp(t, prisma, '$transaction', (async () => {
    throw new Error('DB connection lost');
  }) as unknown as typeof prisma.$transaction);

  const origin = 'https://hodivo.app';
  const app = Fastify();
  t.after(() => app.close());
  registerAdDraftRoutes(app, fakeAuth(owner, origin));

  const res = await app.inject({
    method: 'PUT',
    url: `/api/ad-drafts/${draftId}`,
    headers: { origin },
    payload: {
      ...draft,
      format: 'image',
      artwork: { tall: VALID_JPEG },
    },
  });

  assert.equal(res.statusCode, 503);
  assert.deepEqual([...store.keys()], [prefix + committedRev]);
});

test('GET /api/ad-drafts keeps committed artworkRemovedAt when post-commit R2 cleanup fails', async (t) => {
  withEnv(t, {
    NODE_ENV: 'production',
    AD_DRAFTS_ENABLED: '1',
    ...VALID_R2,
    R2_BUCKET: 'public-papers',
  });

  const owner = 'user-1';
  const expiredDraftId = '11111111-1111-4111-8111-111111111111';
  const activeDraftId = '22222222-2222-4222-8222-222222222222';
  let committedArtworkRemovedAt: Date | null = null;
  let r2CalledInsideTx = false;
  let inTx = false;

  stubProp(t, globalThis, 'fetch', (async () => {
    if (inTx) r2CalledInsideTx = true;
    return new Response('R2 failure', { status: 500 });
  }) as typeof fetch);

  stubProp(t, prisma, '$transaction', (async (
    fn: (tx: unknown) => Promise<unknown>,
  ) => {
    inTx = true;
    try {
      const tx = {
        adDraft: {
          updateMany: async (args: { data: { artworkRemovedAt: Date } }) => {
            committedArtworkRemovedAt = args.data.artworkRemovedAt;
            return { count: 1 };
          },
        },
        syncOutbox: {
          upsert: async () => ({}),
        },
      };
      return await fn(tx);
    } finally {
      inTx = false;
    }
  }) as unknown as typeof prisma.$transaction);

  let findManyCall = 0;
  stubProp(t, prismaRead, 'adDraft', {
    findMany: async () => {
      findManyCall += 1;
      if (findManyCall === 1) {
        return [{ draftId: expiredDraftId, updatedAt: new Date(0) }];
      }
      return [
        {
          draftId: activeDraftId,
          updatedAt: new Date(),
          submittedAt: null,
          creative: { headline: 'Active draft' },
        },
      ];
    },
  } as unknown as typeof prismaRead.adDraft);

  const origin = 'https://hodivo.app';
  const app = Fastify();
  t.after(() => app.close());
  registerAdDraftRoutes(app, fakeAuth(owner, origin));

  const res = await app.inject({ method: 'GET', url: '/api/ad-drafts' });
  assert.equal(res.statusCode, 200);
  assert.equal(r2CalledInsideTx, false);
  assert.ok((committedArtworkRemovedAt as Date | null) instanceof Date);
  const body = res.json() as Array<{ draftId: string; headline: string }>;
  assert.equal(body.length, 1);
  assert.equal(body[0].draftId, activeDraftId);
});

test('decodeJpegDataUrl accepts valid JPEG data URLs and rejects bad prefixes, non-JPEG bytes, and oversize payloads', () => {
  const decoded = decodeJpegDataUrl(VALID_JPEG);
  assert.ok(Buffer.isBuffer(decoded));
  assert.equal(decoded[0], 0xff);
  assert.equal(decoded[1], 0xd8);
  assert.equal(decoded.at(-2), 0xff);
  assert.equal(decoded.at(-1), 0xd9);

  assert.equal(decodeJpegDataUrl(null), null);
  assert.equal(decodeJpegDataUrl(123), null);
  assert.equal(
    decodeJpegDataUrl(
      `data:image/png;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]).toString('base64')}`,
    ),
    null,
  );
  assert.equal(decodeJpegDataUrl('data:image/jpeg;base64,PHN2Zz4='), null);
  const oversized = Buffer.alloc(AD_IMAGE_LIMIT_KB * 1000 + 1, 0);
  oversized[0] = 0xff;
  oversized[1] = 0xd8;
  oversized[2] = 0xff;
  oversized[oversized.length - 2] = 0xff;
  oversized[oversized.length - 1] = 0xd9;
  assert.equal(
    decodeJpegDataUrl(`data:image/jpeg;base64,${oversized.toString('base64')}`),
    null,
  );
});

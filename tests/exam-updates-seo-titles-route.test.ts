import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { PrismaClient } from '../generated/prisma/index.js';
import { registerExamUpdatesRoutes } from '../src/routes/exam-updates.js';
import type { SyncEvent } from '../src/lib/sync-queue.js';

const VALID_TOKEN = 'test-ingest-token-0123456789abcdef0123456789';
const AUTH_HEADER = { authorization: `Bearer ${VALID_TOKEN}` };
const TEST_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  INGEST_TOKEN: VALID_TOKEN,
};

interface FakeRecord {
  id: string;
  slug: string;
  title: string;
  summary: string;
  seoTitle: string | null;
}

interface OutboxRow {
  id: string;
  entityType: string;
  entityId: string;
  status: 'PENDING' | 'SENT';
  createdAt: Date;
  sentAt: Date | null;
}

function createFakeDatabase(
  initial: FakeRecord[],
  options?: { failSlug?: string },
) {
  const rows = new Map(initial.map((row) => [row.slug, { ...row }]));
  const outbox: OutboxRow[] = [];
  const updateCalls: Array<{
    where: { id: string };
    data: Record<string, unknown>;
  }> = [];
  const findCalls: string[] = [];
  let outboxSeq = 1;
  let txCount = 0;

  const syncOutbox = {
    async create(args: {
      data: { entityType: string; entityId: string; status: 'PENDING' };
    }) {
      const row: OutboxRow = {
        id: `outbox-${outboxSeq++}`,
        entityType: args.data.entityType,
        entityId: args.data.entityId,
        status: args.data.status,
        createdAt: new Date(),
        sentAt: null,
      };
      outbox.push(row);
      return row;
    },
    async findMany(args: {
      where: {
        entityType: { in: string[] };
        entityId?: string;
        status: string;
      };
      take: number;
    }) {
      return outbox
        .filter(
          (row) =>
            row.status === args.where.status &&
            args.where.entityType.in.includes(row.entityType) &&
            (args.where.entityId === undefined ||
              row.entityId === args.where.entityId),
        )
        .slice(0, args.take)
        .map((row) => ({
          id: row.id,
          entityType: row.entityType,
          entityId: row.entityId,
        }));
    },
    async updateMany(args: {
      where: { id: { in: string[] }; status: string };
      data: { status: 'SENT'; sentAt: Date };
    }) {
      let count = 0;
      for (const row of outbox) {
        if (
          args.where.id.in.includes(row.id) &&
          row.status === args.where.status
        ) {
          row.status = args.data.status;
          row.sentAt = args.data.sentAt;
          count += 1;
        }
      }
      return { count };
    },
    async count(args: {
      where: {
        entityType: { in: string[] };
        entityId?: string;
        status: string;
      };
    }) {
      return outbox.filter(
        (row) =>
          row.status === args.where.status &&
          args.where.entityType.in.includes(row.entityType) &&
          (args.where.entityId === undefined ||
            row.entityId === args.where.entityId),
      ).length;
    },
  };

  const database = {
    syncOutbox,
    async $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      txCount += 1;
      const tx = {
        syncOutbox,
        recruitmentUpdate: {
          async findUnique(args: {
            where: { slug: string };
            select: Record<string, boolean>;
          }) {
            findCalls.push(args.where.slug);
            if (options?.failSlug === args.where.slug) {
              throw new Error('Transient DB error');
            }
            const found = rows.get(args.where.slug);
            if (!found) return null;
            return {
              id: found.id,
              slug: found.slug,
              seoTitle: found.seoTitle,
            };
          },
          async update(args: {
            where: { id: string };
            data: Record<string, unknown>;
          }) {
            updateCalls.push({
              where: { ...args.where },
              data: { ...args.data },
            });
            for (const row of rows.values()) {
              if (row.id === args.where.id) {
                row.seoTitle = args.data.seoTitle as string | null;
                return { ...row };
              }
            }
            throw new Error(`Record not found for id ${args.where.id}`);
          },
        },
      };
      return fn(tx);
    },
  } as unknown as PrismaClient;

  return {
    database,
    rows,
    outbox,
    updateCalls,
    findCalls,
    getTxCount: () => txCount,
  };
}

function buildApp(
  database: PrismaClient,
  publishEvents?: (
    events: readonly SyncEvent[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>,
) {
  const app = Fastify();
  registerExamUpdatesRoutes(app, TEST_ENV, undefined, {
    database,
    publishEvents,
  });
  return app;
}

test('POST /api/admin/exam-updates/seo-titles rejects missing and wrong tokens with 401', async (t) => {
  const fake = createFakeDatabase([]);
  const app = buildApp(fake.database);
  t.after(() => app.close());

  const missing = await app.inject({
    method: 'POST',
    url: '/api/admin/exam-updates/seo-titles',
    payload: { updates: [{ slug: 'valid-slug', seoTitle: 'New Title' }] },
  });
  assert.equal(missing.statusCode, 401);

  const wrong = await app.inject({
    method: 'POST',
    url: '/api/admin/exam-updates/seo-titles',
    headers: {
      authorization: 'Bearer wrong-token-0123456789abcdef0123456789abcdef',
    },
    payload: { updates: [{ slug: 'valid-slug', seoTitle: 'New Title' }] },
  });
  assert.equal(wrong.statusCode, 401);
  assert.equal(fake.getTxCount(), 0);
});

test('POST /api/admin/exam-updates/seo-titles validates entire batch with 400 before any DB write', async (t) => {
  const fake = createFakeDatabase([
    {
      id: 'upd-1',
      slug: 'valid-slug',
      title: 'Original Title',
      summary: 'Original Summary',
      seoTitle: 'Old SEO Title',
    },
  ]);
  const app = buildApp(fake.database);
  t.after(() => app.close());

  const invalidBodies: Array<{ name: string; payload: string | object }> = [
    { name: 'null body', payload: 'null' },
    { name: 'array body', payload: '[]' },
    { name: 'missing updates', payload: {} },
    { name: 'non-array updates', payload: { updates: 'bad' } },
    { name: 'empty batch', payload: { updates: [] } },
    {
      name: 'more than 500 items',
      payload: {
        updates: Array.from({ length: 501 }, (_, i) => ({
          slug: `slug-${i}`,
          seoTitle: 'Title',
        })),
      },
    },
    {
      name: 'invalid slug uppercase',
      payload: { updates: [{ slug: 'Invalid-Slug', seoTitle: 'Title' }] },
    },
    {
      name: 'invalid slug spaces',
      payload: { updates: [{ slug: 'bad slug', seoTitle: 'Title' }] },
    },
    {
      name: 'blank seoTitle',
      payload: { updates: [{ slug: 'valid-slug', seoTitle: '   ' }] },
    },
    {
      name: 'seoTitle over 200 chars',
      payload: {
        updates: [{ slug: 'valid-slug', seoTitle: 'a'.repeat(201) }],
      },
    },
    {
      name: 'duplicate slug in same request',
      payload: {
        updates: [
          { slug: 'valid-slug', seoTitle: 'First' },
          { slug: 'valid-slug', seoTitle: 'Second' },
        ],
      },
    },
    {
      name: 'undefined seoTitle',
      payload: { updates: [{ slug: 'valid-slug' }] },
    },
    {
      name: 'non-string seoTitle',
      payload: { updates: [{ slug: 'valid-slug', seoTitle: 123 }] },
    },
    {
      name: 'valid first item followed by invalid second item',
      payload: {
        updates: [
          { slug: 'valid-slug', seoTitle: 'Should Not Write' },
          { slug: 'other-slug', seoTitle: '   ' },
        ],
      },
    },
  ];

  for (const testCase of invalidBodies) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/exam-updates/seo-titles',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      payload: testCase.payload,
    });
    assert.equal(
      response.statusCode,
      400,
      `Expected 400 for ${testCase.name}, got ${response.statusCode}: ${response.body}`,
    );
  }

  assert.equal(fake.getTxCount(), 0);
  assert.equal(fake.updateCalls.length, 0);
  assert.equal(fake.outbox.length, 0);
});

test('POST /api/admin/exam-updates/seo-titles handles updated, skipped, not_found, null clear, and outbox sync', async (t) => {
  const fake = createFakeDatabase([
    {
      id: 'upd-1',
      slug: 'ssc-cgl-2026-tier-1',
      title: 'SSC CGL 2026 Tier 1 Original',
      summary: 'Original Summary 1',
      seoTitle: 'Old SEO Title',
    },
    {
      id: 'upd-2',
      slug: 'upsc-cse-2026-prelims',
      title: 'UPSC CSE 2026 Prelims Original',
      summary: 'Original Summary 2',
      seoTitle: 'Same SEO Title',
    },
    {
      id: 'upd-3',
      slug: 'rrb-ntpc-2026-city-slip',
      title: 'RRB NTPC 2026 City Slip Original',
      summary: 'Original Summary 3',
      seoTitle: 'To Be Cleared',
    },
  ]);

  const publishedEvents: SyncEvent[] = [];
  const app = buildApp(fake.database, async (events) => {
    publishedEvents.push(...events);
    return new Set(events.map((e) => `${e.entityType}:${e.entityId}`));
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: 'POST',
    url: '/api/admin/exam-updates/seo-titles',
    headers: AUTH_HEADER,
    payload: {
      updates: [
        { slug: 'ssc-cgl-2026-tier-1', seoTitle: '  New SEO Title  ' },
        { slug: 'upsc-cse-2026-prelims', seoTitle: 'Same SEO Title' },
        { slug: 'rrb-ntpc-2026-city-slip', seoTitle: null },
        { slug: 'missing-exam-update', seoTitle: 'Missing' },
      ],
    },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    total: 4,
    updated: 2,
    skipped: 1,
    notFound: 1,
    failed: 0,
    items: [
      {
        slug: 'ssc-cgl-2026-tier-1',
        action: 'updated',
        id: 'upd-1',
        seoTitle: 'New SEO Title',
      },
      {
        slug: 'upsc-cse-2026-prelims',
        action: 'skipped',
        id: 'upd-2',
        seoTitle: 'Same SEO Title',
      },
      {
        slug: 'rrb-ntpc-2026-city-slip',
        action: 'updated',
        id: 'upd-3',
        seoTitle: null,
      },
      {
        slug: 'missing-exam-update',
        action: 'not_found',
      },
    ],
  });

  // Only seoTitle key is ever passed to update().
  assert.equal(fake.updateCalls.length, 2);
  assert.deepEqual(fake.updateCalls, [
    { where: { id: 'upd-1' }, data: { seoTitle: 'New SEO Title' } },
    { where: { id: 'upd-3' }, data: { seoTitle: null } },
  ]);
  for (const call of fake.updateCalls) {
    assert.deepEqual(Object.keys(call.data), ['seoTitle']);
  }

  // Other fields remain untouched.
  assert.equal(
    fake.rows.get('ssc-cgl-2026-tier-1')?.title,
    'SSC CGL 2026 Tier 1 Original',
  );
  assert.equal(
    fake.rows.get('rrb-ntpc-2026-city-slip')?.summary,
    'Original Summary 3',
  );

  // Outbox created only for changed rows and marked SENT after confirmation.
  assert.equal(fake.outbox.length, 2);
  assert.deepEqual(
    fake.outbox.map((row) => ({
      entityType: row.entityType,
      entityId: row.entityId,
      status: row.status,
    })),
    [
      { entityType: 'RECRUITMENT_UPDATE', entityId: 'upd-1', status: 'SENT' },
      { entityType: 'RECRUITMENT_UPDATE', entityId: 'upd-3', status: 'SENT' },
    ],
  );
  assert.deepEqual(publishedEvents, [
    { entityType: 'RECRUITMENT_UPDATE', entityId: 'upd-1' },
    { entityType: 'RECRUITMENT_UPDATE', entityId: 'upd-3' },
  ]);
});

test('POST /api/admin/exam-updates/seo-titles swallows publishEvents failure and continues after per-item error', async (t) => {
  const fake = createFakeDatabase(
    [
      {
        id: 'upd-fail',
        slug: 'failing-slug',
        title: 'Fail Title',
        summary: 'Fail Summary',
        seoTitle: 'Old',
      },
      {
        id: 'upd-ok',
        slug: 'succeeding-slug',
        title: 'OK Title',
        summary: 'OK Summary',
        seoTitle: 'Old',
      },
    ],
    { failSlug: 'failing-slug' },
  );

  const app = buildApp(fake.database, async () => {
    throw new Error('Redis unavailable');
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: 'POST',
    url: '/api/admin/exam-updates/seo-titles',
    headers: AUTH_HEADER,
    payload: {
      updates: [
        { slug: 'failing-slug', seoTitle: 'Will Fail' },
        { slug: 'succeeding-slug', seoTitle: 'Will Succeed' },
      ],
    },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    total: 2,
    updated: 1,
    skipped: 0,
    notFound: 0,
    failed: 1,
    items: [
      {
        slug: 'failing-slug',
        action: 'failed',
        error: 'Transient DB error',
      },
      {
        slug: 'succeeding-slug',
        action: 'updated',
        id: 'upd-ok',
        seoTitle: 'Will Succeed',
      },
    ],
  });

  // Outbox row remains PENDING for retry when Redis publish fails.
  assert.equal(fake.outbox.length, 1);
  assert.equal(fake.outbox[0]?.entityId, 'upd-ok');
  assert.equal(fake.outbox[0]?.status, 'PENDING');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { readJob } from '../src/lib/corporate-jobs/job-detail.js';
import { listTracking } from '../src/lib/corporate-jobs/tracking.js';
import { parseJobQuery } from '../src/lib/corporate-jobs/parse-job-query.js';
import {
  idFromRoleSlug,
  roleSlug,
} from '../src/lib/corporate-jobs/role-slug.js';
import { visibleWhere } from '../src/lib/corporate-jobs/visible-where.js';
import { toSharedCard } from '../src/lib/corporate-jobs/shared-card.js';
import type { PrismaClient } from '../generated/prisma/index.js';
import { registerCorporatePublicRoutes } from '../src/routes/corporate-public.js';
import { registerCorporateTrackingRoutes } from '../src/routes/corporate-tracking.js';

const card = (over: object) => ({
  salaryMin: 10,
  salaryMax: 20,
  salaryCurrency: 'INR',
  salaryPeriod: 'YEAR' as const,
  workMode: 'HYBRID' as const,
  remoteScope: null,
  ...over,
});

test('a shared card hides only what differs between cities', () => {
  const first = card({}) as Parameters<typeof toSharedCard>[0];
  const same = toSharedCard(first, [first, first]);
  assert.equal(same.salaryMin, 10);
  assert.equal(same.payVaries, false);
  const other = card({ salaryMin: 8 }) as Parameters<typeof toSharedCard>[0];
  const mixed = toSharedCard(first, [first, other]);
  assert.equal(mixed.salaryMin, null);
  assert.equal(mixed.payVaries, true);
  assert.equal(mixed.workMode, 'HYBRID');
  assert.equal(mixed.workModeVaries, false);
});

const query = (text: string) => parseJobQuery(new URLSearchParams(text));

await test('reads the filters a page sends', () => {
  const result = query(
    'q= nurse &field=HEALTHCARE&country=nl&city=Utrecht&workMode=hybrid,remote&type=internship,full_time&role=data-analyst-abc123&visa=true&experience=3&days=7&page=2&utm_source=x',
  );
  assert.ok(result.ok);
  assert.deepEqual(result.query, {
    q: 'nurse',
    field: 'HEALTHCARE',
    country: 'NL',
    city: 'Utrecht',
    workModes: ['REMOTE', 'HYBRID'],
    types: ['FULL_TIME', 'INTERNSHIP'],
    roleId: 'abc123',
    visa: true,
    experience: 3,
    days: 7,
    page: 2,
  });
  const empty = query('');
  assert.ok(empty.ok);
  assert.equal(empty.query.page, 1);
});

await test('refuses filters it cannot honour', () => {
  const bad = [
    'field=IT',
    'country=NLD',
    'page=0',
    'page=501',
    'days=30',
    'experience=-1',
    'workMode=hybrid,office',
    `q=${'x'.repeat(101)}`,
  ];
  for (const text of bad) assert.equal(query(text).ok, false, text);
});

await test('only live, recent jobs of companies that stayed are shown', () => {
  const now = new Date('2026-12-27T12:00:00.000Z');
  const where = visibleWhere(now);
  assert.equal(where.status, 'LIVE');
  assert.deepEqual(where.publishedAt, {
    gt: new Date('2026-12-13T12:00:00.000Z'),
    lte: now,
  });
  assert.deepEqual(where.company, { removalRequestedAt: null });
  assert.deepEqual(where.OR, [
    { closingDate: null },
    { closingDate: { gte: new Date('2026-12-27') } },
  ]);
});

await test('closing day stays open until the next UTC midnight, then only saved history remains', async () => {
  const closingDate = new Date('2026-12-27');
  const job = {
    publishedAt: closingDate,
    closingDate,
    status: 'LIVE',
    company: { removalRequestedAt: null },
    role: { name: 'Developer', id: 'abc123', stages: [] },
    applyUrl: 'https://example.org/apply',
    salaryMin: null,
    salaryMax: null,
  };
  const db = {
    corporateJob: { findUnique: async () => job, findMany: async () => [] },
    corporateJobTracking: {
      findMany: async () =>
        [job, { ...job, closingDate: null }].map((job) => ({
          savedAt: closingDate,
          appliedAt: null,
          job,
        })),
    },
  } as unknown as PrismaClient;
  const last = new Date('2026-12-27T23:59:59.999Z');
  const next = new Date('2026-12-28T00:00:00Z');
  assert.equal(typeof (await readJob(db, 'developer', last)), 'object');
  assert.equal(await readJob(db, 'developer', next), 'gone');
  const [closed, open] = await listTracking(db, 'student', next);
  assert.equal(closed.removed, true);
  assert.equal('applyUrl' in closed, false);
  assert.equal(open.removed, false);
  assert.equal(open.applyUrl, job.applyUrl);
  assert.equal('closingDate' in open, false);
});

await test('a role address is readable and still finds its role', () => {
  const slug = roleSlug({ id: 'cm123abc', name: 'Frontend Developer' });
  assert.equal(slug, 'frontend-developer-cm123abc');
  assert.equal(idFromRoleSlug(slug), 'cm123abc');
  assert.equal(idFromRoleSlug('bad slug!'), null);
});

await test('saved jobs need a signed-in user', async () => {
  const app = Fastify();
  registerCorporateTrackingRoutes(app, null);
  for (const [method, url] of [
    ['GET', '/api/corporate/tracking'],
    ['PUT', '/api/corporate/tracking/abc'],
  ] as const) {
    const response = await app.inject({
      method,
      url,
      payload: { saved: true },
    });
    assert.equal(response.statusCode, 503, url);
  }
  await app.close();
});

await test('limits public corporate routes per cf-connecting-ip only', async () => {
  const app = Fastify();
  const db = {
    corporateRole: { findMany: async () => [] },
  } as unknown as PrismaClient;
  registerCorporatePublicRoutes(app, db, 2);
  app.get('/other', async () => ({ ok: true }));
  try {
    const get = (url: string, ip?: string) =>
      app.inject({
        method: 'GET',
        url,
        headers: ip ? { 'cf-connecting-ip': ip } : undefined,
      });

    const roles = '/api/corporate/roles';
    assert.equal((await get(roles, '203.0.113.1')).statusCode, 200);
    assert.equal((await get(roles, '203.0.113.1')).statusCode, 200);
    const blocked = await get(roles, '203.0.113.1');
    assert.equal(blocked.statusCode, 429);
    assert.ok(Number(blocked.headers['retry-after']) >= 1);
    const body: unknown = blocked.json();
    assert.ok(typeof body === 'object' && body !== null && 'error' in body);

    assert.equal((await get('/other', '203.0.113.1')).statusCode, 200);
    assert.equal((await get(roles, '203.0.113.2')).statusCode, 200);

    for (let i = 0; i < 4; i++) {
      assert.equal((await get(roles)).statusCode, 200);
    }
  } finally {
    await app.close();
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { decideSave } from '../src/lib/corporate-jobs/decide-save.js';
import { syncCorporateCompany } from '../src/lib/corporate-jobs/sync-company.js';
import { registerCorporateIngestRoute } from '../src/routes/corporate-jobs-ingest.js';

const now = new Date('2026-12-27T15:00:00.000Z');
const date = (day: string) => new Date(`${day}T00:00:00.000Z`);
const incoming = {
  companyId: 'acme',
  employerJobId: '200',
  sourceUrl: 'https://acme.example/careers/frontend',
  locationKey: 'nl||amsterdam',
  postedDate: null as Date | null,
  closingDate: null as Date | null,
};
const row = (employerJobId: string | null, lastSeenAt = now) => ({
  ...incoming,
  employerJobId,
  lastSeenAt,
});
const decide = (stored: ReturnType<typeof row>[], overrides: object = {}) =>
  decideSave(stored, { ...incoming, ...overrides }, now);

await test('a reused page with a new ID is a new job', () => {
  assert.equal(decide([row('100')]).action, 'create');
});

await test('without an ID, the page belongs to the job seen most recently', () => {
  const stored = [row('100', date('2026-12-01')), row('200')];
  const result = decide(stored, { employerJobId: null });
  assert.ok(result.action === 'seen');
  assert.equal(result.job, stored[1]);
});

await test('only fresh, open jobs are added', () => {
  const action = (overrides: object) => decide([], overrides).action;
  assert.equal(action({}), 'create');
  assert.equal(action({ postedDate: date('2026-12-24') }), 'create');
  assert.equal(action({ postedDate: date('2026-12-23') }), 'reject');
  assert.equal(action({ postedDate: date('2026-12-30') }), 'reject');
  assert.equal(action({ closingDate: date('2026-12-27') }), 'create');
  assert.equal(action({ closingDate: date('2026-12-26') }), 'reject');
});

await test('a job we already hold is seen again however old it is', () => {
  const stored = [row('200')];
  const result = decide(stored, { postedDate: date('2026-12-01') });
  assert.equal(result.action, 'seen');
});

await test('the endpoint needs the token and reports each job', async () => {
  const token = 'a'.repeat(32);
  const saved: string[] = [];
  const app = Fastify();
  registerCorporateIngestRoute(app, { INGEST_TOKEN: token }, async (job) => {
    saved.push(job.title);
    if (job.title === 'Boom') throw new Error('database is down');
    return { outcome: 'created' };
  });
  const job = {
    company: { name: 'Acme', careersUrl: 'https://acme.example/careers' },
    employerJobId: '200',
    sourceUrl: 'https://acme.example/careers/200',
    applyUrl: 'https://acme.example/careers/200/apply',
    title: 'Welder',
    employerTitle: 'Welder II',
    seoTitle: 'Welder at Acme, Amsterdam',
    seoDescription: 'Weld steel parts at Acme in Amsterdam.',
    field: 'MANUFACTURING',
    role: 'Welder',
    summary: 'Welder at Acme in Amsterdam.',
    countryCode: 'NL',
    city: 'Amsterdam',
  };
  const send = (payload: object, authorization = `Bearer ${token}`) =>
    app.inject({
      method: 'POST',
      url: '/api/internal/corporate-jobs',
      headers: { authorization },
      payload,
    });

  assert.equal((await send({ jobs: [job] }, 'Bearer nope')).statusCode, 401);
  assert.equal((await send({ jobs: [] })).statusCode, 400);
  assert.equal((await send({ jobs: Array(101).fill(job) })).statusCode, 400);
  assert.deepEqual(saved, []);

  const response = await send({
    jobs: [job, { ...job, title: 'Boom' }, { ...job, field: 'IT' }, job],
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().results, [
    { index: 0, outcome: 'created' },
    { index: 1, outcome: 'failed' },
    { index: 2, outcome: 'rejected', errors: ['field'] },
    { index: 3, outcome: 'created' },
  ]);
  await app.close();
});

await test('the read copy is locked before reading, and drops deleted rows', async () => {
  const calls: string[] = [];
  const log = (name: string) => async () => calls.push(name);
  let company: object | null = {
    id: 'c1',
    jobs: [{ id: 'j1', slug: 'job-one', indexable: false, role: { id: 'r1' } }],
  };
  const master = {
    corporateCompany: {
      findUnique: async () => (calls.push('read'), structuredClone(company)),
    },
  };
  const tx = {
    $executeRaw: log('lock'),
    corporateCompany: {
      findUnique: async () => null,
      upsert: log('company'),
      deleteMany: log('dropCompany'),
    },
    corporateJob: { upsert: log('job'), deleteMany: log('dropJobs') },
    corporateRole: { createMany: log('roles') },
  };
  const slave = {
    $transaction: async (run: (t: typeof tx) => unknown) => run(tx),
  };
  const sync = () =>
    syncCorporateCompany('c1', master as never, slave as never);

  await sync();
  assert.deepEqual(calls, [
    'lock',
    'read',
    'company',
    'roles',
    'dropJobs',
    'job',
  ]);
  calls.length = 0;
  company = null;
  await sync();
  assert.deepEqual(calls, ['lock', 'read', 'dropJobs', 'dropCompany']);
});

await test('the gone endpoint needs the token and closes each slug', async () => {
  const token = 'a'.repeat(32);
  const closed: string[] = [];
  const app = Fastify();
  registerCorporateIngestRoute(
    app,
    { INGEST_TOKEN: token },
    undefined,
    (slug) =>
      Promise.resolve(
        (closed.push(slug), { outcome: 'rejected', errors: ['slug'] }),
      ),
  );
  const send = (authorization?: string) =>
    app.inject({
      method: 'POST',
      url: '/api/internal/corporate-jobs/gone',
      headers: authorization ? { authorization } : {},
      payload: { jobs: [{ slug: 'dev-acme' }, { slug: 7 }] },
    });
  assert.equal((await send()).statusCode, 401);
  const reply = await send(`Bearer ${token}`);
  assert.equal(reply.statusCode, 200);
  assert.deepEqual(closed, ['dev-acme']);
  await app.close();
});

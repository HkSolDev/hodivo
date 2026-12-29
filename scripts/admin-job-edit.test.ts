// Published job edits: authorization, previews, safe writes, shared links and page refresh.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { buildApp } from '../src/app.js';
import { parseJobEdit } from '../src/lib/job-edit-fields.js';
import { sourceSyncEvent } from '../src/lib/sync-queue.js';
import { applySyncEvent } from '../src/worker/sync-worker.js';
import { authDatabase } from './helpers/auth-database.js';

const connection = process.env.TEST_DATABASE_URL;
const editToken = 'fictional-job-editor-token-for-tests';
const env = {
  AUTH_ENABLED: 'false',
  INGEST_TOKEN: 'fictional-job-ingest-token-for-tests',
};
const slug = 'sample-assistant';
const reason = 'Correct the revised notice';
const url = `/api/admin/jobs/${slug}`;
const changes = {
  displayTitle: 'Senior Assistant',
  applyUrl: 'https://example.gov.in/new',
  notificationPdfUrl: null,
};
const preview = { reason, changes, dryRun: true };

test('PATCH requires a dedicated job edit token', async (t) => {
  const disabled = buildApp(undefined, env);
  t.after(() => disabled.close());
  const app = buildApp(undefined, { ...env, JOB_EDIT_TOKEN: editToken });
  t.after(() => app.close());
  const request = { method: 'PATCH', url, payload: preview } as const;
  const headers = { authorization: `Bearer ${env.INGEST_TOKEN}` };
  assert.equal(
    (await disabled.inject({ ...request, headers })).statusCode,
    503,
  );
  assert.equal((await app.inject(request)).statusCode, 401);
  assert.equal((await app.inject({ ...request, headers })).statusCode, 401);
});

test('a job edit token equal to the upload token is refused', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'job-edit-token-'));
  t.after(() => rm(directory, { recursive: true }));
  const file = join(directory, 'token');
  await writeFile(file, env.INGEST_TOKEN);
  for (const reused of [
    { ...env, JOB_EDIT_TOKEN: env.INGEST_TOKEN },
    { ...env, JOB_EDIT_TOKEN_FILE: file },
  ]) {
    const app = buildApp(undefined, reused);
    t.after(() => app.close());
    const response = await app.inject({
      method: 'PATCH',
      url,
      headers: { authorization: `Bearer ${env.INGEST_TOKEN}` },
      payload: preview,
    });
    assert.equal(response.statusCode, 503);
  }
});

test('a malformed value inside reviewedDetails is refused by name', async (t) => {
  const app = buildApp(undefined, { ...env, JOB_EDIT_TOKEN: editToken });
  t.after(() => app.close());
  const cases: [string, unknown, string][] = [
    ['locations', ['Sample City', null], 'locations[1]'],
    ['exam_dates', '2026-01-01', 'exam_dates'],
    ['pay', { currency: 1 }, 'pay.currency'],
    ['fee_rules', [{ amount: '100' }], 'fee_rules[0].amount'],
    ['fee_rules', [{ categories: 'SC' }], 'fee_rules[0].categories'],
    ['fee_rules', [{ categories: [{}] }], 'fee_rules[0].categories[0]'],
    [
      'experience_rules',
      [{ conditions: {} }],
      'experience_rules[0].conditions',
    ],
    ['vacancy_breakdown', ['UR: 4'], 'vacancy_breakdown[0]'],
    ['vacancy_breakdown', [{ category: {} }], 'vacancy_breakdown[0].category'],
    [
      'category_wise_vacancies',
      [{ category: 'UR', count: 1.5 }],
      'category_wise_vacancies[0].count',
    ],
    ['official_syllabus', [{ subject: 1 }], 'official_syllabus[0].subject'],
    ['historical_cutoffs', [{ notes: {} }], 'historical_cutoffs[0].notes'],
    [
      'historical_cutoffs',
      [{ cutoffs: { UR: {} } }],
      'historical_cutoffs[0].cutoffs',
    ],
    ['youtube_resources', [{ url: 5 }], 'youtube_resources[0].url'],
  ];
  for (const [key, value, path] of cases) {
    const response = await app.inject({
      method: 'PATCH',
      url,
      headers: { authorization: `Bearer ${editToken}` },
      payload: { ...preview, changes: { reviewedDetails: { [key]: value } } },
    });
    assert.equal(response.statusCode, 400, path);
    assert.ok(
      response.json().error.startsWith(`reviewedDetails.${path} must be `),
      `${path}: ${response.json().error}`,
    );
  }
});

test('well-formed reviewedDetails values pass, with nulls and unread keys', () => {
  const reviewedDetails = {
    pay: { minimum_amount: 100, maximum_amount: null, currency: 'INR' },
    fee_rules: [{ categories: ['SC'], amount: 0, conditions: null }],
    vacancy_breakdown: [{ category: 'UR', count: 4, source_page: 2 }],
    official_syllabus: [{ subject: 'Maths', marks: 50, topics: ['Algebra'] }],
    historical_cutoffs: [{ examYear: 2025, cutoffs: { UR: 80.5, SC: '70' } }],
    locations: [],
    exam_dates: null,
    custom_note: { any: 1 },
  };
  const { details } = parseJobEdit({
    ...preview,
    changes: { reviewedDetails },
  });
  assert.deepEqual(details, reviewedDetails);
});

async function seed(t: TestContext) {
  const { database } = await authDatabase(t, connection!);
  const source = await database.source.create({
    data: {
      name: 'Sample Board',
      url: 'https://example.gov.in/notice',
      applyUrl: 'https://example.gov.in/old',
      notificationPdfUrl: 'https://example.gov.in/notice.pdf',
    },
  });
  const post = await database.post.create({
    data: {
      sourceId: source.id,
      slug,
      postName: 'Assistant',
      reviewedDetails: { post_name: 'Assistant', locations: ['Sample City'] },
      maxAge: 30,
      publishedAt: new Date('2026-01-01'),
    },
  });
  return { database, source, post };
}

async function setup(t: TestContext) {
  const { database, source, post } = await seed(t);
  const publishEvents = t.mock.fn(async () => {
    throw new Error('Redis unavailable');
  });
  const app = buildApp(
    undefined,
    { ...env, JOB_EDIT_TOKEN: editToken },
    undefined,
    undefined,
    undefined,
    { database, publishEvents },
  );
  t.after(() => app.close());
  const patch = (payload: Record<string, unknown>) =>
    app.inject({
      method: 'PATCH',
      url,
      headers: { authorization: `Bearer ${editToken}` },
      payload,
    });
  async function assertUnchanged(expectedSource = source) {
    assert.deepEqual(await database.post.findMany(), [post]);
    assert.deepEqual(await database.source.findMany(), [expectedSource]);
    assert.equal(await database.syncOutbox.count(), 0);
    assert.equal(await database.notificationOutboxEvent.count(), 0);
    assert.equal(publishEvents.mock.callCount(), 0);
  }
  return { database, source, post, patch, publishEvents, assertUnchanged };
}

test('invalid edits write nothing', { skip: !connection }, async (t) => {
  const { patch, assertUnchanged } = await setup(t);
  for (const payload of [
    { reason, changes },
    { ...preview, reason: 'two\nlines' },
    { ...preview, changes: {} },
    { ...preview, changes: { ...changes, slug: 'other' } },
    { ...preview, changes: { postName: 'Other' } },
    { ...preview, changes: { reviewedDetails: { apply_url: 'x' } } },
    { ...preview, changes: { applyUrl: 'https://example.gov.in:81/a' } },
    { ...preview, changes: { vacancies: 1.5 } },
    { ...preview, changes: { minAge: 31 } },
    { ...preview, changes: { applicationLastDate: '2026-02-30' } },
    { ...preview, changes: { applyUrl: 'javascript:void(0)' } },
    { ...preview, changes: { reviewedDetails: { locations: 'text' } } },
  ]) {
    assert.equal(
      (await patch(payload)).statusCode,
      400,
      JSON.stringify(payload),
    );
  }
  await assertUnchanged();
});

test(
  'dry run is read-only and a later link change invalidates its version',
  { skip: !connection },
  async (t) => {
    const { database, source, patch, assertUnchanged } = await setup(t);
    const response = await patch(preview);
    assert.equal(response.statusCode, 200);
    const { version, changed, dryRun } = response.json();
    assert.equal(dryRun, true);
    assert.ok(version);
    assert.deepEqual(changed, {
      reviewedDetails: {
        from: { display_title: null },
        to: { display_title: changes.displayTitle },
      },
      applyUrl: { from: source.applyUrl, to: changes.applyUrl },
      notificationPdfUrl: { from: source.notificationPdfUrl, to: null },
    });
    await assertUnchanged();
    const updated = await database.source.update({
      where: { id: source.id },
      data: { applyUrl: 'https://example.gov.in/newer' },
    });
    assert.equal((await patch({ reason, changes, version })).statusCode, 409);
    await assertUnchanged(updated);
  },
);

test(
  'apply preserves slug and publication, leaving sync pending on Redis failure',
  { skip: !connection },
  async (t) => {
    const { database, source, post, patch, publishEvents } = await setup(t);
    const { version } = (await patch(preview)).json();
    const response = await patch({ reason, changes, version });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().dryRun, false);
    const edited = await database.post.findUniqueOrThrow({
      where: { id: post.id },
      include: { source: true },
    });
    assert.equal(edited.slug, slug);
    assert.deepEqual(edited.publishedAt, post.publishedAt);
    assert.equal(edited.postName, post.postName);
    assert.deepEqual(edited.reviewedDetails, {
      post_name: 'Assistant',
      display_title: changes.displayTitle,
      locations: ['Sample City'],
    });
    assert.equal(edited.reviewNote, reason);
    assert.ok(edited.reviewedAt);
    assert.equal(edited.source.applyUrl, changes.applyUrl);
    assert.equal(edited.source.notificationPdfUrl, null);
    assert.equal(await database.notificationOutboxEvent.count(), 0);
    assert.equal(publishEvents.mock.callCount(), 1);
    assert.deepEqual(
      await database.syncOutbox.findMany({
        select: { entityType: true, entityId: true, status: true },
      }),
      [{ ...sourceSyncEvent(source.id), status: 'PENDING' }],
    );
  },
);

test(
  'a shared link edit lists both affected slugs',
  { skip: !connection },
  async (t) => {
    const { database, source, patch } = await setup(t);
    await database.post.create({
      data: {
        sourceId: source.id,
        slug: 'sample-clerk',
        postName: 'Clerk',
        publishedAt: new Date(),
      },
    });
    const edit = { reason, changes: { applyUrl: null } };
    const { version } = (await patch({ ...edit, dryRun: true })).json();
    const response = await patch({ ...edit, version });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().affectedSlugs.sort(), [
      slug,
      'sample-clerk',
    ]);
  },
);

test(
  'the copies the page reads follow their fields, on sibling jobs too',
  { skip: !connection },
  async (t) => {
    const { database, source, post, patch } = await setup(t);
    const old = 'https://example.gov.in/old';
    await database.post.update({
      where: { id: post.id },
      data: {
        reviewedDetails: {
          apply_url: old,
          application_last_date: '2026-01-31',
          max_age: 30,
        },
      },
    });
    await database.post.create({
      data: {
        sourceId: source.id,
        slug: 'sample-clerk',
        postName: 'Clerk',
        reviewedDetails: { apply_url: old },
      },
    });
    await database.post.create({
      data: {
        sourceId: source.id,
        slug: 'sample-driver',
        postName: 'Driver',
        reviewedDetails: { apply_url: 'https://example.gov.in/driver' },
      },
    });
    const edit = {
      reason,
      changes: {
        applyUrl: null,
        applicationLastDate: '2026-02-28',
        maxAge: null,
      },
    };
    const { version } = (await patch({ ...edit, dryRun: true })).json();
    assert.equal((await patch({ ...edit, version })).statusCode, 200);
    const posts = await database.post.findMany({ orderBy: { slug: 'asc' } });
    assert.deepEqual(
      posts.map((row) => row.reviewedDetails),
      [
        {
          apply_url: null,
          application_last_date: '2026-02-28',
          max_age: null,
        },
        { apply_url: null },
        { apply_url: 'https://example.gov.in/driver' },
      ],
    );
  },
);

test(
  'a stale copy is corrected even when the column is already right',
  { skip: !connection },
  async (t) => {
    const { database, post, patch } = await setup(t);
    await database.post.update({
      where: { id: post.id },
      data: { reviewedDetails: { max_age: 25 } },
    });
    const edit = { reason, changes: { maxAge: 30 } };
    const { version, changed } = (
      await patch({ ...edit, dryRun: true })
    ).json();
    assert.deepEqual(changed, {
      reviewedDetails: { from: { max_age: 25 }, to: { max_age: 30 } },
    });
    assert.equal((await patch({ ...edit, version })).statusCode, 200);
    const saved = await database.post.findUniqueOrThrow({
      where: { id: post.id },
    });
    assert.deepEqual(saved.reviewedDetails, { max_age: 30 });
  },
);

test(
  'only one of several simultaneous edits with the same version is applied',
  { skip: !connection },
  async (t) => {
    const { database, patch } = await setup(t);
    const { version } = (await patch(preview)).json();
    const responses = await Promise.all(
      [1, 2, 3, 4].map((vacancies) =>
        patch({ reason, changes: { vacancies }, version }),
      ),
    );
    assert.deepEqual(
      responses.map(({ statusCode }) => statusCode).sort(),
      [200, 409, 409, 409],
    );
    assert.equal(await database.syncOutbox.count(), 1);
  },
);

test(
  'SOURCE sync requests revalidation by job slug',
  { skip: !connection },
  async (t) => {
    const { database, source } = await seed(t);
    const { database: replica } = await authDatabase(t, connection!);
    const targets: (string | null)[] = [];
    t.mock.method(globalThis, 'fetch', async (endpoint: URL) => {
      targets.push(endpoint.searchParams.get('jobId'));
      return new Response(null, { status: 200 });
    });
    await applySyncEvent(sourceSyncEvent(source.id), database, replica, {
      ...env,
      FRONTEND_REVALIDATE_URL: 'https://frontend.example/api/revalidate-jobs',
    });
    assert.ok(targets.includes(slug), JSON.stringify(targets));
  },
);

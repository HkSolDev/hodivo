// Display names in job lists and the markdown job page, and the cached-list refresh trigger.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Prisma } from '../generated/prisma/index.js';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { listAppliedJobs } from '../src/lib/applied-jobs.js';
import { matchingPrepJobs } from '../src/lib/government-prep-jobs.js';
import {
  getPublicPaperDetail,
  getPublicPaperHub,
} from '../src/lib/public-papers.js';
import { listSavedJobs } from '../src/lib/saved-jobs.js';
import { authDatabase } from './helpers/auth-database.js';

const connection = process.env.TEST_DATABASE_URL;
const sourceData = {
  name: 'Sample Board',
  url: 'https://example.gov.in/notice',
};

test('the markdown job page is headed by the display name', async () => {
  // Kept out of the type check: Next.js files follow other compiler settings.
  const file: string = '../lib/markdown-negotiation.js';
  const { renderMarkdownForPath } = await import(file);
  const heading = async (reviewedDetails?: object) => {
    const { markdown } = await renderMarkdownForPath('/jobs/sample', {
      fetchImpl: async () =>
        Response.json({ postName: 'Assistant', reviewedDetails }),
    });
    return markdown.split('\n')[0];
  };
  assert.equal(
    await heading({ display_title: 'Senior Assistant' }),
    '# Senior Assistant',
  );
  assert.equal(await heading({ locations: [] }), '# Assistant');
  assert.equal(await heading(), '# Assistant');
});

test(
  'every job list sends only the display name from reviewedDetails',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    // Saved and applied lists have no database parameter.
    const original = Reflect.get(prisma, '$transaction');
    const useTransaction = (value: unknown) =>
      Object.defineProperty(prisma, '$transaction', {
        configurable: true,
        value,
      });
    useTransaction(database.$transaction.bind(database));
    t.after(() => useTransaction(original));

    const examKey = 'sample-exam';
    const authUserId = 'sample-user';
    await database.authUser.create({
      data: { id: authUserId, name: 'Sample', email: 'sample@example.test' },
    });
    const source = await database.source.create({ data: sourceData });
    const details = {
      renamed: {
        display_title: 'Senior Assistant',
        locations: ['Sample City'],
        salary: 'Level 4',
      },
      plain: { locations: ['Sample City'], salary: 'Level 4' },
      bare: undefined,
    };
    for (const [id, reviewedDetails] of Object.entries(details)) {
      await database.post.create({
        data: {
          id,
          sourceId: source.id,
          postName: `Assistant ${id}`,
          examKey,
          reviewedDetails,
          minEducationLevel: 'BACHELORS',
          educationRequired: 'Degree in Electrical Engineering',
          applicationLastDate: new Date('2099-01-01'),
        },
      });
      await database.savedJob.create({ data: { authUserId, postId: id } });
      await database.appliedJob.create({ data: { authUserId, postId: id } });
    }
    await database.examPaper.create({
      data: {
        examKey,
        slug: 'paper',
        examName: 'Sample Exam',
        title: 'Sample Paper',
        year: 2025,
        jobId: 'renamed',
      },
    });
    const track = await database.governmentPrepTrack.create({
      data: {
        id: 'sample-track',
        position: 1,
        names: { electrical: 'Electrical Engineering' },
        country: 'IN',
        family: 'sample',
        branch: 'electrical',
        level: 'BACHELORS',
        aliases: [],
        published: true,
        syllabusYear: 2026,
        syllabusUrl: 'https://example.gov.in/syllabus',
        checkedOn: new Date('2026-01-01'),
        orderNote: 'Sample',
      },
    });

    const app = buildApp(undefined, { AUTH_ENABLED: 'false' }, database);
    t.after(() => app.close());
    const response = await app.inject('/api/jobs');
    assert.equal(response.statusCode, 200);
    const publicJobs = response.json().data;

    const lists: Record<string, unknown> = {
      public: publicJobs,
      saved: (await listSavedJobs(authUserId, 1)).data,
      applied: (await listAppliedJobs(authUserId, 1)).data,
      preparation: await matchingPrepJobs(database, track),
      paperHub: (await getPublicPaperHub(examKey, database))?.jobs,
      paperPage: (await getPublicPaperDetail(examKey, 'paper', database))?.jobs,
    };
    for (const [name, list] of Object.entries(lists)) {
      // Compare what a client receives: JSON drops undefined values.
      const jobs = JSON.parse(JSON.stringify(list)) as {
        id: string;
        postName: string;
        reviewedDetails?: unknown;
      }[];
      assert.equal(jobs.length, 3, name);
      for (const job of jobs) {
        assert.equal(job.postName, `Assistant ${job.id}`, name);
        if (job.id === 'renamed')
          assert.deepEqual(
            job.reviewedDetails,
            { display_title: 'Senior Assistant' },
            name,
          );
        else assert.ok(!('reviewedDetails' in job), `${name}: ${job.id}`);
      }
    }
    const renamed = publicJobs.find(
      ({ id }: { id: string }) => id === 'renamed',
    );
    assert.deepEqual(renamed.locations, ['Sample City']);
  },
);

test(
  'the listing revision advances only when list content changes',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    const source = await database.source.create({ data: sourceData });
    const { id } = await database.post.create({
      data: { sourceId: source.id, postName: 'Assistant' },
    });
    const revision = async () =>
      (await database.jobsListingRevision.findFirstOrThrow()).revision;
    const title = { display_title: 'Senior Assistant' };
    const place = { ...title, locations: ['Sample City'] };

    const edits: [string, Prisma.PostUpdateInput, boolean][] = [
      ['title set', { reviewedDetails: title }, true],
      ['locations set', { reviewedDetails: place }, true],
      ['posted date', { officialPostedDate: new Date('2026-01-01') }, true],
      ['other detail', { reviewedDetails: { ...place, salary: 'x' } }, false],
      ['review note', { reviewNote: 'Checked' }, false],
      [
        'title cleared',
        { reviewedDetails: { locations: ['Sample City'] } },
        true,
      ],
    ];
    for (const [label, data, advances] of edits) {
      const before = await revision();
      await database.post.update({ where: { id }, data });
      assert.equal((await revision()) !== before, advances, label);
    }
  },
);

import assert from 'node:assert/strict';
import test from 'node:test';
import type { Prisma, PrismaClient } from '../generated/prisma/index.js';
import { buildApp } from '../src/app.js';
import { activeApplicationWhere } from '../src/lib/application-deadline.js';
import { noExamRows } from '../tests/no-exam-rows.js';

const url = '/api/prep/government';
const token = 'p'.repeat(32);
const nav = {
  id: 'ee',
  names: { electrical: 'Electrical Engineering' },
  country: 'IN',
  family: 'gate',
  exam: null,
  branch: 'electrical',
  level: 'BACHELORS',
};
const questions = Array.from({ length: 9 }, (_, i) => ({
  id: String(i),
  section: 'math',
  topic: i < 5 ? 'a' : 'b',
}));
const topic = (key: string) => ({
  key,
  videos: [],
  practice: [`math--${key}`],
});

function fixture(published = true, branch: string | null = nav.branch) {
  const track = {
    ...nav,
    branch,
    published,
    practiceExamKey: 'bank',
    paperExamKey: 'papers',
    subjects: [
      {
        key: 'math',
        videos: [{ youtubeId: 'first' }],
        practiceSections: ['math', 'gone', 'math'],
        topics: [
          topic('a'),
          topic('b'),
          topic('gone'),
          { key: 'empty', practice: [], videos: [] },
        ],
      },
      { key: 'empty', videos: [], practiceSections: [], topics: [] },
    ],
  };
  const read = {
    governmentPrepTrack: {
      findMany({
        where,
        select,
        orderBy,
      }: Prisma.GovernmentPrepTrackFindManyArgs) {
        assert.deepEqual(orderBy, { position: 'asc' });
        assert.deepEqual(
          Object.keys(select ?? {}).sort(),
          Object.keys(nav).sort(),
        );
        return published || !where?.published ? [nav] : [];
      },
      findFirst({ where, include }: Prisma.GovernmentPrepTrackFindFirstArgs) {
        if (where?.id !== nav.id || (!published && where.published))
          return null;
        const ordered = { orderBy: { position: 'asc' } };
        assert.deepEqual(include?.subjects, {
          ...ordered,
          include: {
            videos: ordered,
            topics: { ...ordered, include: { videos: ordered } },
          },
        });
        return track;
      },
    },
    mockTestExam: noExamRows,
    mockTestSet: {
      findMany({ where }: Prisma.MockTestSetFindManyArgs) {
        assert.equal(where?.examKey, 'bank');
        return [
          {
            isCountOnly: true,
            questionIds: [...questions.map((q) => q.id), '0', 'missing'],
          },
        ];
      },
    },
    mockQuestion: { findMany: () => questions },
    examPaper: {
      findMany({ where }: Prisma.ExamPaperFindManyArgs) {
        assert.deepEqual(where, { examKey: 'papers', isPublished: true });
        return [{ slug: 'previous' }];
      },
    },
    post: {
      findMany({ where, take }: Prisma.PostFindManyArgs) {
        assert.ok(take && take > 0 && take <= 50);
        assert.deepEqual(where?.OR, activeApplicationWhere().OR);
        assert.deepEqual(where?.applicationLastDate, { not: null });
        assert.equal(where?.minEducationLevel, 'BACHELORS');
        const requirement = where.educationRequired;
        assert.deepEqual(requirement, {
          contains: 'Electrical',
          mode: 'insensitive',
        });
        const deadline = where.OR?.[1].applicationLastDate;
        assert.ok(
          deadline &&
            typeof deadline === 'object' &&
            'gte' in deadline &&
            deadline.gte instanceof Date,
        );
        const today = deadline.gte;
        const rows = [
          ['BACHELORS', today, 'Degree in Electrical Engineering'],
          ['BACHELORS', new Date(0), 'Degree in Electrical Engineering'],
          ['DIPLOMA', today, 'Diploma in Electrical Engineering'],
          ['BACHELORS', today, 'ITI Electrician'],
          ['BACHELORS', today, 'Mechanical Engineering'],
          [
            'BACHELORS',
            today,
            'Degree in Mechanical Engineering. Experience in Electrical Engineering',
          ],
          ['BACHELORS', today, 'ITI in Electrical Engineering'],
          ['BACHELORS', today, 'Degree in Bioelectrical Engineering'],
          [
            'BACHELORS',
            today,
            'Mechanical Engineering degree for Electrical Engineering department',
          ],
          ['BACHELORS', today, null],
        ] as const;
        return rows
          .filter(
            ([level, date, text]) =>
              level === where.minEducationLevel &&
              date >= today &&
              text?.includes(requirement.contains),
          )
          .map(([, applicationLastDate, educationRequired]) => ({
            applicationLastDate,
            educationRequired,
            postName: 'Engineer',
            source: {
              url: '',
              notificationPdfUrl: null,
              officialSiteUrl: null,
              applyUrl: null,
            },
          }));
      },
    },
  };
  return buildApp(
    undefined,
    { INGEST_TOKEN: token },
    read as unknown as PrismaClient,
  );
}

test('drafts are hidden on both routes unless the ingest token matches', async (t) => {
  const app = fixture(false);
  t.after(() => app.close());
  for (const authorization of [
    undefined,
    'Bearer ' + 'x'.repeat(32),
    'Bearer ' + token,
  ]) {
    const headers = authorization ? { authorization } : {};
    const list = await app.inject({ url, headers });
    const detail = await app.inject({ url: url + '/ee', headers });
    const preview = authorization === 'Bearer ' + token;
    assert.equal(list.statusCode, 200);
    assert.deepEqual(list.json(), { courses: preview ? [nav] : [] });
    assert.equal(detail.statusCode, preview ? 200 : 404);
    if (preview) assert.equal(detail.headers['cache-control'], 'no-store');
  }
});

test('ordered course retains empty topics, counts real questions and links only available sets', async (t) => {
  const app = fixture();
  t.after(() => app.close());
  const response = await app.inject(url + '/ee');
  assert.equal(response.statusCode, 200, response.body);
  const { subjects, papers, jobs } = response.json();
  assert.deepEqual(
    subjects.map((s: { key: string }) => s.key),
    ['math', 'empty'],
  );
  assert.equal(subjects[0].videos[0].youtubeId, 'first');
  assert.equal(subjects[0].questionCount, 9);
  assert.deepEqual(subjects[0].practiceSets, [
    { setSlug: 'section-math', questionCount: 9 },
  ]);
  assert.deepEqual(
    subjects[0].topics.map(
      (q: { key: string; questionCount: number; practiceSets: unknown[] }) => [
        q.key,
        q.questionCount,
        q.practiceSets,
      ],
    ),
    [
      ['a', 5, [{ setSlug: 'topic-math--a', questionCount: 5 }]],
      ['b', 4, []],
      ['gone', 0, []],
      ['empty', 0, []],
    ],
  );
  assert.deepEqual(subjects[0].topics[3].videos, []);
  assert.deepEqual(papers, [{ slug: 'previous' }]);
  assert.deepEqual(
    jobs.map((j: { label: string }) => j.label),
    ['your degree qualifies'],
  );
});

test('unknown branch returns no jobs and skips the candidate query', async (t) => {
  const app = fixture(true, null);
  t.after(() => app.close());
  const response = await app.inject(url + '/ee');
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json().jobs, []);
});

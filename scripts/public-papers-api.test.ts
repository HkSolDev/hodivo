import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { resolveAffiliateRecommendation } from '../src/lib/affiliate-recommendations.js';
import { createPublicPapersCache } from '../src/lib/public-papers-cache.js';
import { getPublicJob } from '../src/lib/public-jobs.js';

function createFakeRedis() {
  const store = new Map<string, string>();
  const gets: string[] = [];
  const sets: string[] = [];
  return {
    store,
    gets,
    sets,
    client: {
      isReady: true,
      isOpen: true,
      async get(key: string) {
        gets.push(key);
        return store.get(key) ?? null;
      },
      async set(key: string, value: string) {
        sets.push(key);
        store.set(key, value);
        return 'OK';
      },
      destroy() {},
    },
  };
}

function createFakePapersDb() {
  const papers = [
    {
      id: 'paper-1',
      examKey: 'upsc-nda',
      slug: '2026-nda-1-mathematics',
      examName: 'UPSC NDA & NA',
      title: 'NDA & NA (I) 2026 Mathematics',
      year: 2026,
      stageOrPaper: 'Paper-I Mathematics',
      language: 'English / Hindi',
      questionCount: 120,
      durationMinutes: 150,
      maxMarks: 300,
      questionPaperR2Url:
        'https://files.hodivo.app/papers/upsc-nda/2026-nda-1-mathematics/qp.pdf',
      questionPaperOfficialUrl:
        'https://www.upsc.gov.in/sites/default/files/QP-NDA-I-2026-MATH.pdf',
      questionPaperSizeBytes: 1_800_000,
      answerKeyR2Url:
        'https://files.hodivo.app/papers/upsc-nda/2026-nda-1-mathematics/ak.pdf',
      answerKeyOfficialUrl:
        'https://www.upsc.gov.in/sites/default/files/AK-NDA-I-2026-MATH.pdf',
      answerKeySizeBytes: 380_000,
      answerKeyStatus: 'FINAL',
      previewQuestions: [
        {
          number: 1,
          prompt: 'What is the derivative of sin(x)?',
          topic: 'Calculus',
        },
      ],
      isPublished: true,
      createdAt: new Date('2026-05-01T00:00:00Z'),
      updatedAt: new Date('2026-05-02T00:00:00Z'),
    },
    {
      id: 'paper-2',
      examKey: 'upsc-nda',
      slug: '2025-nda-2-gat',
      examName: 'UPSC NDA & NA',
      title: 'NDA & NA (II) 2025 GAT',
      year: 2025,
      stageOrPaper: 'Paper-II GAT',
      language: 'English / Hindi',
      questionCount: 150,
      durationMinutes: 150,
      maxMarks: 600,
      questionPaperR2Url:
        'https://files.hodivo.app/papers/upsc-nda/2025-nda-2-gat/qp.pdf',
      questionPaperOfficialUrl:
        'https://www.upsc.gov.in/sites/default/files/QP-NDA-II-2025-GAT.pdf',
      questionPaperSizeBytes: 2_100_000,
      answerKeyR2Url: null,
      answerKeyOfficialUrl: null,
      answerKeySizeBytes: null,
      answerKeyStatus: 'NONE',
      previewQuestions: null,
      isPublished: true,
      createdAt: new Date('2025-10-01T00:00:00Z'),
      updatedAt: new Date('2025-10-02T00:00:00Z'),
    },
    {
      id: 'paper-draft',
      examKey: 'ssc-chsl',
      slug: '2026-chsl-tier-1',
      examName: 'SSC CHSL',
      title: 'SSC CHSL 2026 Tier 1 Draft',
      year: 2026,
      stageOrPaper: 'Tier-1',
      language: 'English',
      questionCount: 100,
      durationMinutes: 60,
      maxMarks: 200,
      questionPaperR2Url: null,
      questionPaperOfficialUrl: null,
      questionPaperSizeBytes: null,
      answerKeyR2Url: null,
      answerKeyOfficialUrl: null,
      answerKeySizeBytes: null,
      answerKeyStatus: 'NONE',
      previewQuestions: null,
      isPublished: false,
      createdAt: new Date('2026-05-01T00:00:00Z'),
      updatedAt: new Date('2026-05-02T00:00:00Z'),
    },
  ];

  const posts = [
    {
      id: 'job-nda-2026',
      slug: 'upsc-nda-2026-job-nda',
      examKey: 'upsc-nda',
      postName: 'UPSC NDA & NA Examination (I) 2026',
      organization: 'Union Public Service Commission',
      postGroup: 'Group A',
      payLevel: 'Level 10',
      vacancies: 400,
      applicationLastDate: new Date('2026-12-31T00:00:00Z'),
      officialPostedDate: new Date('2026-01-01T00:00:00Z'),
      ageAsOnDate: null,
      minAge: 16,
      maxAge: 19,
      educationRequired: '12th Pass',
      minEducationLevel: '12th',
      minMarksPercent: null,
      reviewedDetails: null,
      eligibilityRules: null,
      categoryRelaxationApplies: false,
      categoryRelaxationRules: null,
      source: {
        name: 'UPSC',
        url: 'https://www.upsc.gov.in/examinations/nda-2026',
        notificationPdfUrl:
          'https://www.upsc.gov.in/sites/default/files/Notif-NDA-2026.pdf',
        officialSiteUrl: 'https://www.upsc.gov.in',
        applyUrl: 'https://upsconline.nic.in',
        fetchedAt: new Date('2026-01-02T00:00:00Z'),
      },
    },
    {
      id: 'job-no-exam-key',
      slug: 'misc-job-2026',
      examKey: null,
      postName: 'Misc Recruitment 2026',
      organization: 'State Board',
      postGroup: null,
      payLevel: null,
      vacancies: 10,
      applicationLastDate: null,
      officialPostedDate: null,
      ageAsOnDate: null,
      minAge: null,
      maxAge: null,
      educationRequired: 'Graduate',
      minEducationLevel: 'graduate',
      minMarksPercent: null,
      reviewedDetails: null,
      eligibilityRules: null,
      categoryRelaxationApplies: true,
      categoryRelaxationRules: null,
      source: {
        name: 'State Board',
        url: 'https://example.gov.in/misc',
        notificationPdfUrl: null,
        officialSiteUrl: 'https://example.gov.in',
        applyUrl: null,
        fetchedAt: new Date('2026-01-02T00:00:00Z'),
      },
    },
  ];

  let revision = 'rev-1';
  let paperFindManyCalls = 0;

  const db = {
    get paperFindManyCalls() {
      return paperFindManyCalls;
    },
    setRevision(next: string) {
      revision = next;
    },
    async $queryRaw() {
      return [{ revision }];
    },
    examPaper: {
      async findMany(args?: {
        where?: { isPublished?: boolean; examKey?: string };
      }) {
        paperFindManyCalls += 1;
        return papers.filter((p) => {
          if (
            args?.where?.isPublished !== undefined &&
            p.isPublished !== args.where.isPublished
          ) {
            return false;
          }
          if (
            args?.where?.examKey !== undefined &&
            p.examKey !== args.where.examKey
          ) {
            return false;
          }
          return true;
        });
      },
      async findFirst(args?: {
        where?: { examKey?: string; slug?: string; isPublished?: boolean };
      }) {
        return (
          papers.find(
            (p) =>
              p.examKey === args?.where?.examKey &&
              p.slug === args?.where?.slug &&
              (args?.where?.isPublished === undefined ||
                p.isPublished === args.where.isPublished),
          ) ?? null
        );
      },
    },
    post: {
      async findMany(args?: { where?: { examKey?: string } }) {
        return posts.filter(
          (p) => !args?.where?.examKey || p.examKey === args.where.examKey,
        );
      },
      async findUnique(args: { where: { id?: string; slug?: string } }) {
        return (
          posts.find(
            (p) =>
              (args.where.id && p.id === args.where.id) ||
              (args.where.slug && p.slug === args.where.slug),
          ) ?? null
        );
      },
    },
  };

  return db;
}

test('GET /api/papers returns populated published hubs only and rejects non-GET', async () => {
  const db = createFakePapersDb();
  const app = buildApp(undefined, {}, db as never);

  const methodRes = await app.inject({ method: 'POST', url: '/api/papers' });
  assert.equal(methodRes.statusCode, 405);
  assert.equal(methodRes.headers.allow, 'GET');

  const res = await app.inject({ method: 'GET', url: '/api/papers' });
  assert.equal(res.statusCode, 200);
  const body = res.json() as {
    hubs: Array<{
      examKey: string;
      examName: string;
      paperCount: number;
      latestYear: number;
    }>;
  };
  assert.deepEqual(body.hubs, [
    {
      examKey: 'upsc-nda',
      examName: 'UPSC NDA & NA',
      paperCount: 2,
      latestYear: 2026,
    },
  ]);

  await app.close();
});

test('GET /api/papers/:examKey returns published papers and linked jobs, or 404 for an unknown examKey', async () => {
  const db = createFakePapersDb();
  const app = buildApp(undefined, {}, db as never);

  const badRes = await app.inject({
    method: 'GET',
    url: '/api/papers/UPPER_CASE!',
  });
  assert.equal(badRes.statusCode, 400);

  const okRes = await app.inject({
    method: 'GET',
    url: '/api/papers/upsc-nda',
  });
  assert.equal(okRes.statusCode, 200);
  const okBody = okRes.json() as {
    examKey: string;
    examName: string | null;
    paperCount: number;
    latestYear: number | null;
    papers: Array<{ slug: string }>;
    jobs: Array<{ id: string }>;
  };
  assert.equal(okBody.examKey, 'upsc-nda');
  assert.equal(okBody.examName, 'UPSC NDA & NA');
  assert.equal(okBody.paperCount, 2);
  assert.equal(okBody.latestYear, 2026);
  assert.equal(okBody.papers.length, 2);
  assert.equal(okBody.jobs.length, 1);
  assert.equal(okBody.jobs[0]?.id, 'job-nda-2026');

  const emptyRes = await app.inject({
    method: 'GET',
    url: '/api/papers/nonexistent-exam',
  });
  assert.equal(emptyRes.statusCode, 404);
  assert.equal((await app.inject('/api/papers/ssc-chsl')).statusCode, 404);

  await app.close();
});

test('GET /api/papers/:examKey/:slug returns full paper with previewQuestions + jobs, or 404 on missing/unpublished', async () => {
  const db = createFakePapersDb();
  const app = buildApp(undefined, {}, db as never);

  const okRes = await app.inject({
    method: 'GET',
    url: '/api/papers/upsc-nda/2026-nda-1-mathematics',
  });
  assert.equal(okRes.statusCode, 200);
  const body = okRes.json() as {
    paper: {
      slug: string;
      answerKeyStatus: string;
      previewQuestions: unknown[];
    };
    jobs: Array<{ id: string }>;
  };
  assert.equal(body.paper.slug, '2026-nda-1-mathematics');
  assert.equal(body.paper.answerKeyStatus, 'FINAL');
  assert.equal(body.paper.previewQuestions.length, 1);
  assert.equal(body.jobs[0]?.id, 'job-nda-2026');

  const draftRes = await app.inject({
    method: 'GET',
    url: '/api/papers/ssc-chsl/2026-chsl-tier-1',
  });
  assert.equal(draftRes.statusCode, 404);

  const missingRes = await app.inject({
    method: 'GET',
    url: '/api/papers/upsc-nda/does-not-exist',
  });
  assert.equal(missingRes.statusCode, 404);

  await app.close();
});

test('getPublicJob includes papers matched by examKey and [] when examKey is null', async () => {
  const db = createFakePapersDb();

  const withPapers = await getPublicJob('job-nda-2026', db as never);
  assert.ok(withPapers);
  assert.equal(withPapers.examKey, 'upsc-nda');
  assert.equal(withPapers.papers.length, 2);
  assert.equal(withPapers.papers[0]?.slug, '2026-nda-1-mathematics');

  const withoutPapers = await getPublicJob('job-no-exam-key', db as never);
  assert.ok(withoutPapers);
  assert.equal(withoutPapers.examKey, null);
  assert.deepEqual(withoutPapers.papers, []);
});

test('createPublicPapersCache caches hubs/hub/detail by ExamPaperCacheRevision and invalidates on revision bump', async () => {
  const db = createFakePapersDb();
  const fakeRedis = createFakeRedis();
  const cache = createPublicPapersCache(
    'redis://localhost:6379',
    fakeRedis.client as never,
  );

  const first = await cache.readHubs(db as never);
  assert.equal(first.hubs.length, 1);
  assert.equal(db.paperFindManyCalls, 1);

  const second = await cache.readHubs(db as never);
  assert.equal(second.hubs.length, 1);
  assert.equal(db.paperFindManyCalls, 1);
  assert.ok(
    fakeRedis.sets.some((k) => k.startsWith('hodivo:papers:hubs:v1:rev-1')),
  );

  db.setRevision('rev-2');
  const third = await cache.readHubs(db as never);
  assert.equal(third.hubs.length, 1);
  assert.equal(db.paperFindManyCalls, 2);
  assert.ok(
    fakeRedis.sets.some((k) => k.startsWith('hodivo:papers:hubs:v1:rev-2')),
  );

  cache.close();
});

test('paper recommendations reuse only the explicitly linked job exam catalogue and matching stage', async (t) => {
  const previousFlag = process.env.AFFILIATE_ENABLED;
  process.env.AFFILIATE_ENABLED = 'true';
  t.after(() => {
    if (previousFlag === undefined) delete process.env.AFFILIATE_ENABLED;
    else process.env.AFFILIATE_ENABLED = previousFlag;
  });
  const db = createFakePapersDb();
  const sourcePaper = await db.examPaper.findFirst({
    where: { examKey: 'upsc-nda', slug: '2026-nda-1-mathematics' },
  });
  const sourceJob = await db.post.findUnique({ where: { id: 'job-nda-2026' } });
  assert.ok(sourcePaper && sourceJob);
  const job = { ...sourceJob, examKey: 'ssc-cgl', postName: 'SSC CGL Tier 1' };
  const jobPick = resolveAffiliateRecommendation({
    examKey: job.examKey,
    postName: job.postName,
    title: job.postName,
    organization: job.organization,
  });
  assert.equal(jobPick?.primary.id, 'ssc-cgl-tier1-examatlas');
  const untiered = jobPick?.secondaryOffers?.find(
    (offer) => offer.id === 'ssc-exams-testseriespro-package',
  );
  assert.ok(untiered);
  for (const [jobId, stage, examKey, title] of [
    [job.id, 'Tier I', 'synthetic-paper-exam', 'Synthetic paper'],
    [job.id, 'Tier 2', 'synthetic-paper-exam', 'Tier 1 paper'],
    [null, 'Tier 1', 'synthetic-paper-exam', 'Synthetic paper'],
    [job.id, 'Tier I', 'cdb-direct-recruitment', 'CDB LDC paper'],
  ] as const) {
    const fake = {
      ...db,
      examPaper: {
        ...db.examPaper,
        findFirst: async () => ({
          ...sourcePaper,
          examKey,
          examName: 'Synthetic exam',
          slug: 'synthetic-paper',
          title,
          jobId,
          stageOrPaper: stage,
          job: jobId ? job : null,
        }),
      },
      post: { ...db.post, findMany: async () => [job] },
    };
    const app = buildApp(undefined, {}, fake as never);
    t.after(() => app.close());
    const response = await app.inject(`/api/papers/${examKey}/synthetic-paper`);
    assert.equal(response.statusCode, 200);
    const body = response.json();
    const offers = body.recommendation
      ? [
          body.recommendation.primary,
          ...(body.recommendation.secondaryOffers ?? []),
        ]
      : [];
    assert.equal(
      offers.some(
        (offer) =>
          offer.id === jobPick.primary.id && offer.url === jobPick.primary.url,
      ),
      jobId !== null &&
        stage === 'Tier I' &&
        examKey === 'synthetic-paper-exam',
    );
    assert.equal(
      offers.some((offer) => offer.id === untiered.id),
      jobId !== null && examKey === 'synthetic-paper-exam',
    );
    assert.ok(!body.recommendation?.contextualSearch);
    assert.equal(body.paper.answerKeyStatus, 'FINAL');
  }

  const civilJob = {
    ...sourceJob,
    examKey: 'ssc-je',
    postName: 'SSC Junior Engineer Civil',
  };
  const civilRecommendation = resolveAffiliateRecommendation({
    examKey: civilJob.examKey,
    postName: civilJob.postName,
  });
  const civilOffer = civilRecommendation?.secondaryOffers?.find(
    (offer) => offer.id === 'ssc-je-civil-testbook-series',
  );
  assert.ok(civilOffer);
  for (const discipline of ['Civil', 'Electrical']) {
    const fake = {
      ...db,
      examPaper: {
        ...db.examPaper,
        findFirst: async () => ({
          ...sourcePaper,
          examKey: 'synthetic-paper-exam',
          examName: 'Synthetic exam',
          slug: 'synthetic-paper',
          title: `Synthetic ${discipline} paper`,
          jobId: civilJob.id,
          stageOrPaper: 'Paper I',
          job: civilJob,
        }),
      },
      post: { ...db.post, findMany: async () => [] },
    };
    const app = buildApp(undefined, {}, fake as never);
    t.after(() => app.close());
    const response = await app.inject(
      '/api/papers/synthetic-paper-exam/synthetic-paper',
    );
    assert.equal(response.statusCode, 200);
    const recommendation = response.json().recommendation;
    assert.equal(
      [
        recommendation?.primary,
        ...(recommendation?.secondaryOffers ?? []),
      ].some((offer) => offer?.url === civilOffer.url),
      discipline === 'Civil',
    );
  }
});

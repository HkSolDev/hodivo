import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_PRODUCTION_ORIGIN,
  HOME_SEO_DESCRIPTION,
  HOME_SEO_TITLE,
  HOW_IT_WORKS_SEO_DESCRIPTION,
  HOW_IT_WORKS_SEO_TITLE,
  homeCatalogMetadata,
  homePageJsonLd,
  jobMetadata,
  jobPostingJsonLd,
  jobShareUrl,
  publicPageMetadata,
  stripBrandSuffix,
  trustedPublicOrigin,
  displayJobName,
} from '../components/jobs/job-sharing';
import { buildRobots, PRIVATE_DISALLOW_PATHS } from '../app/robots';
import {
  buildSitemapEntries,
  generateSitemap,
  isSitemapEligibleJob,
} from '../app/sitemap';
import type { PublicJobItem } from '../components/jobs/job-card';
import { COMMUNITY_PLATFORMS } from '../frontend/community-links';

test('public previews use individual facts and an absolute shared image', () => {
  const first = jobMetadata(
    {
      id: 'one',
      postName: 'Research Associate',
      organization: 'Example Institute',
      vacancies: 1,
      applicationLastDate: '2026-11-05',
    },
    'https://jobs.example',
  );
  const second = jobMetadata(
    { id: 'two', postName: 'Typist' },
    'https://jobs.example',
  );
  assert.equal(first.title, 'Research Associate — Example Institute');
  assert.match(first.description!, /1 vacancy/);
  assert.match(first.description!, /2026-11-05/);
  assert.equal(first.alternates?.canonical, 'https://jobs.example/jobs/one');
  assert.notEqual(first.title, second.title);
  assert.doesNotMatch(second.description!, /null|undefined|deadline|vacancies/);
  assert.match(
    JSON.stringify(first.openGraph),
    /https:\/\/jobs.example\/jobs\/one\/share-image/,
  );
  assert.equal(
    jobShareUrl('one', 'https://jobs.example/path?private=value'),
    'https://jobs.example/jobs/one',
  );
});

test('job metadata keeps qualification alternatives and experience readable', () => {
  const metadata = jobMetadata(
    {
      id: 'consultant',
      postName: 'Senior Consultant',
      educationRequired:
        'Senior Consultant: • Any one of: • Master’s degree • B.Tech. • plus • 7 years experience',
    },
    'https://jobs.example',
  );
  assert.match(
    String(metadata.description),
    /Senior Consultant: Any one of: Master’s degree; B.Tech\.; plus 7 years experience/,
  );
  assert.doesNotMatch(String(metadata.description), /:;|; plus;/);
  assert.equal(metadata.openGraph?.description, metadata.description);
  assert.equal(metadata.twitter?.description, metadata.description);
  const inlinePlus = jobMetadata({
    id: 'two',
    postName: 'Role',
    educationRequired:
      'Any one of: • Degree • Diploma • plus 7 years experience',
  });
  assert.match(
    String(inlinePlus.description),
    /Degree; Diploma; plus 7 years experience/,
  );
  const missing = jobMetadata({
    id: 'three',
    postName: 'Role',
    educationRequired: null,
  });
  assert.doesNotMatch(String(missing.description), /undefined|null/);
});

test('job metadata uses the reviewed SEO title and a job-specific image', () => {
  const metadata = jobMetadata(
    {
      id: 'one',
      slug: 'typist-one',
      postName: 'Typist',
      seoTitle: 'Example Board Typist 2026',
    },
    'https://jobs.example',
  );
  assert.equal(metadata.title, 'Example Board Typist 2026');
  assert.match(
    JSON.stringify(metadata.openGraph),
    /jobs\/typist-one\/share-image/,
  );
});

test('job metadata fallback avoids duplicating organization and respects title length budget', () => {
  const deduped = jobMetadata({
    id: 'one',
    postName: 'PGIMER Chandigarh Pharmacist Recruitment 2026',
    organization: 'PGIMER Chandigarh',
  });
  assert.equal(deduped.title, 'PGIMER Chandigarh Pharmacist Recruitment 2026');

  const trimmed = jobMetadata({
    id: 'two',
    postName:
      'Senior Technical Assistant (Civil & Electrical) Recruitment 2026',
    organization: 'National Highways Authority of India',
  });
  assert.ok(
    String(trimmed.title).length <= 60,
    `Expected <= 60 chars, got ${String(trimmed.title).length}: ${trimmed.title}`,
  );
});

test('missing origin does not invent public URLs; invalid or staging configured origin fails', () => {
  assert.equal(
    jobMetadata({ id: 'one', postName: 'Typist' }).openGraph,
    undefined,
  );
  assert.throws(() =>
    jobMetadata(
      { id: 'one', postName: 'Typist' },
      'https://jobs.example/private',
    ),
  );
  assert.throws(() =>
    jobMetadata(
      { id: 'one', postName: 'Typist' },
      'https://staging.hodivo.app',
    ),
  );
  assert.throws(() =>
    jobMetadata({ id: 'one', postName: 'Typist' }, 'http://hodivo.app'),
  );
  assert.equal(
    trustedPublicOrigin('http://localhost:8080', {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }),
    'https://hodivo.app',
  );
  assert.equal(
    trustedPublicOrigin('https://preview.hodivo.app', {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }),
    'https://hodivo.app',
  );
});

test('brand suffix helper and metadata avoid duplicated Hodivo branding', () => {
  assert.equal(
    stripBrandSuffix('Job Details | Hodivo | Hodivo'),
    'Job Details',
  );
  const metadata = jobMetadata(
    {
      id: 'one',
      postName: 'Junior Research Fellow | Hodivo',
      organization: 'IIIT Pune | Hodivo',
    },
    'https://hodivo.app',
  );
  assert.equal(metadata.title, 'Junior Research Fellow — IIIT Pune');
});

test('homepage, pagination, and query metadata apply canonical and robots policy', () => {
  const rootMeta = homeCatalogMetadata({}, 'https://hodivo.app');
  assert.deepEqual(rootMeta.title, { absolute: HOME_SEO_TITLE });
  assert.equal(rootMeta.description, HOME_SEO_DESCRIPTION);
  assert.equal(rootMeta.alternates?.canonical, 'https://hodivo.app/');
  assert.equal(rootMeta.robots, undefined);

  const pageTwoMeta = homeCatalogMetadata({ page: '2' }, 'https://hodivo.app');
  assert.equal(pageTwoMeta.title, 'Indian Government Jobs — Page 2');
  assert.equal(pageTwoMeta.alternates?.canonical, 'https://hodivo.app/?page=2');
  assert.equal(pageTwoMeta.robots, undefined);

  const generatedLinkMeta = homeCatalogMetadata(
    {
      page: '2',
      sort: 'newest',
      layout: 'rows',
      recLayout: 'cards',
      recSort: 'soonest',
    },
    'https://hodivo.app',
  );
  assert.equal(
    generatedLinkMeta.alternates?.canonical,
    'https://hodivo.app/?page=2',
  );
  assert.equal(generatedLinkMeta.robots, undefined);

  const filteredMeta = homeCatalogMetadata(
    { q: 'engineer', qualification: 'BACHELORS', page: '2' },
    'https://hodivo.app',
  );
  assert.equal(filteredMeta.alternates?.canonical, 'https://hodivo.app/');
  assert.deepEqual(filteredMeta.robots, { index: false, follow: true });

  const redundantPageOneMeta = homeCatalogMetadata(
    { page: '1' },
    'https://hodivo.app',
  );
  assert.equal(
    redundantPageOneMeta.alternates?.canonical,
    'https://hodivo.app/',
  );
  assert.deepEqual(redundantPageOneMeta.robots, { index: false, follow: true });

  const howMeta = publicPageMetadata({
    title: HOW_IT_WORKS_SEO_TITLE,
    description: HOW_IT_WORKS_SEO_DESCRIPTION,
    pathname: '/how-it-works',
    origin: 'https://hodivo.app',
  });
  assert.equal(howMeta.title, 'How It Works');
  assert.equal(
    howMeta.alternates?.canonical,
    'https://hodivo.app/how-it-works',
  );
});

test('home JSON-LD emits Organization and WebSite with trusted origin and contact social links', () => {
  const schemas = homePageJsonLd('https://hodivo.app');
  assert.deepEqual(schemas, [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Hodivo',
      url: 'https://hodivo.app',
      logo: 'https://hodivo.app/icon.png',
      sameAs: COMMUNITY_PLATFORMS.map((item) => item.href),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Hodivo',
      url: 'https://hodivo.app',
      publisher: {
        '@type': 'Organization',
        name: 'Hodivo',
        url: 'https://hodivo.app',
      },
    },
  ]);
  assert.doesNotMatch(JSON.stringify(schemas), /SearchAction/);
  assert.equal(
    (homePageJsonLd('https://preview.hodivo.app')[1] as { url: string }).url,
    'https://hodivo.app',
  );
});

test('robots route allows public pages, disallows private/API routes, and declares production sitemap', () => {
  const robotsConfig = buildRobots('http://localhost:8080');
  assert.equal(robotsConfig.sitemap, 'https://hodivo.app/sitemap.xml');
  assert.ok(!Array.isArray(robotsConfig.rules));
  assert.equal(robotsConfig.rules.userAgent, '*');
  assert.equal(robotsConfig.rules.allow, '/');
  assert.deepEqual(robotsConfig.rules.disallow, [...PRIVATE_DISALLOW_PATHS]);
  for (const requiredDisallow of [
    '/profile',
    '/saved',
    '/results',
    '/sign-in',
    '/auth/',
    '/admin/',
    '/api/',
  ]) {
    assert.ok(
      (robotsConfig.rules.disallow as string[]).includes(requiredDisallow),
      `Expected ${requiredDisallow} in robots disallow list`,
    );
  }
});

test('sitemap includes only verified live jobs with IST deadline cutoff and fails safely on upstream errors', async () => {
  // 2026-11-11 20:00 UTC is 2026-11-12 01:30 IST (so 2026-11-11 is expired in IST, 2026-11-12 is still open)
  const nowAfterIstMidnight = new Date('2026-11-11T20:00:00.000Z');
  const fixtureJobs: PublicJobItem[] = [
    {
      id: 'live-today-ist',
      postName: 'Scientist B',
      organization: 'DRDO',
      applicationLastDate: '2026-11-12',
      vacancies: 4,
      educationRequired: 'B.E./B.Tech',
      source: { name: 'DRDO' },
    },
    {
      id: 'expired-yesterday-ist',
      postName: 'Expired Clerk',
      organization: 'SSC',
      applicationLastDate: '2026-11-11',
      vacancies: 1,
      educationRequired: 'Graduation',
      source: { name: 'SSC' },
    },
    {
      id: 'unknown-deadline',
      postName: 'Pharmacist Grade I',
      organization: 'HLL Lifecare Limited',
      applicationLastDate: null,
      vacancies: null,
      educationRequired: 'B.Pharm',
      source: { name: 'HLL' },
    },
    {
      id: 'live-today-ist',
      postName: 'Scientist B Duplicate',
      organization: 'DRDO',
      applicationLastDate: '2026-11-25',
      vacancies: 4,
      educationRequired: 'B.E./B.Tech',
      source: { name: 'DRDO' },
    },
    {
      id: 'invalid/id/../../admin',
      postName: 'Invalid Path Job',
      organization: 'Test',
      applicationLastDate: '2026-11-25',
      vacancies: 1,
      educationRequired: 'Graduation',
      source: { name: 'Test' },
    },
  ];

  assert.equal(
    isSitemapEligibleJob(fixtureJobs[0]!, nowAfterIstMidnight),
    true,
  );
  assert.equal(
    isSitemapEligibleJob(fixtureJobs[1]!, nowAfterIstMidnight),
    false,
  );
  assert.equal(
    isSitemapEligibleJob(fixtureJobs[2]!, nowAfterIstMidnight),
    false,
  );

  const entries = buildSitemapEntries(fixtureJobs, {
    hubSlugs: ['latest', 'closing-soon', 'graduate', 'btech'],
    origin: 'https://hodivo.app',
    now: nowAfterIstMidnight,
  });

  assert.deepEqual(
    entries.map((entry) => entry.url),
    [
      'https://hodivo.app/',
      'https://hodivo.app/jobs',
      'https://hodivo.app/jobs/closed',
      'https://hodivo.app/papers',
      'https://hodivo.app/mock-tests',
      'https://hodivo.app/how-it-works',
      'https://hodivo.app/about',
      'https://hodivo.app/contact',
      'https://hodivo.app/advertise',
      'https://hodivo.app/privacy',
      'https://hodivo.app/terms',
      'https://hodivo.app/typing',
      'https://hodivo.app/typing/exam',
      'https://hodivo.app/typing/leaderboard',
      'https://hodivo.app/tools/prepare-file',
      'https://hodivo.app/jobs/latest',
      'https://hodivo.app/jobs/closing-soon',
      'https://hodivo.app/jobs/graduate',
      'https://hodivo.app/jobs/btech',
      'https://hodivo.app/jobs/live-today-ist',
    ],
  );
  for (const entry of entries) {
    assert.equal(entry.lastModified, undefined);
  }

  // Design-review preview responses must exclude preview jobs
  const previewEntries = await generateSitemap({
    origin: 'https://hodivo.app',
    backendUrl: 'http://backend.internal',
    now: nowAfterIstMidnight,
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          data: fixtureJobs,
          pagination: {
            page: 1,
            pageSize: 100,
            totalItems: fixtureJobs.length,
            totalPages: 1,
          },
          designReview: true,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as typeof fetch,
  });
  assert.deepEqual(
    previewEntries.map((entry) => entry.url),
    [
      'https://hodivo.app/',
      'https://hodivo.app/jobs',
      'https://hodivo.app/jobs/closed',
      'https://hodivo.app/papers',
      'https://hodivo.app/mock-tests',
      'https://hodivo.app/how-it-works',
      'https://hodivo.app/about',
      'https://hodivo.app/contact',
      'https://hodivo.app/advertise',
      'https://hodivo.app/privacy',
      'https://hodivo.app/terms',
      'https://hodivo.app/typing',
      'https://hodivo.app/typing/exam',
      'https://hodivo.app/typing/leaderboard',
      'https://hodivo.app/tools/prepare-file',
    ],
  );

  // Upstream failure or stale unconfirmed data must throw rather than fabricating an empty job sitemap
  await assert.rejects(() =>
    generateSitemap({
      origin: 'https://hodivo.app',
      backendUrl: 'http://backend.internal',
      fetchImpl: (async () =>
        new Response('Service Unavailable', { status: 503 })) as typeof fetch,
    }),
  );

  await assert.rejects(() =>
    generateSitemap({
      origin: 'https://hodivo.app',
      backendUrl: 'http://backend.internal',
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            data: fixtureJobs,
            pagination: {
              page: 1,
              pageSize: 100,
              totalItems: 1,
              totalPages: 1,
            },
            freshnessUnconfirmed: true,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )) as typeof fetch,
    }),
  );
});

test('jobPostingJsonLd emits complete JobPosting with state/city mapping, supports remote rules, and drops missing date/location or expired jobs', () => {
  const activeNow = new Date('2026-11-26T10:00:00.000Z');
  const completeCityJob = {
    id: 'cmwuoizpt000c4naq7iijfspn',
    postName: 'Multi-Tasking Staff (MTS)',
    organization: 'Government of NCT of Delhi / Departments & Bodies',
    vacancies: 1075,
    officialPostedDate: '2026-11-06T00:00:00.000Z',
    applicationLastDate: '2026-12-11T00:00:00.000Z',
    educationRequired:
      'Matriculation (10th) or equivalent from a recognized Board',
    reviewedDetails: {
      locations: [
        'New Delhi',
        'Bengaluru',
        'Bhopal, Madhya Pradesh',
        'Neyveli (TN)',
      ],
      employment_type: 'Permanent',
      pay: {
        minimum_amount: 18000,
        maximum_amount: 56900,
        currency: 'INR',
        period: 'monthly',
      },
    },
  };

  const jsonLd = jobPostingJsonLd(
    completeCityJob,
    'https://hodivo.app',
    activeNow,
  );
  assert.ok(jsonLd);
  const alternatives = jobPostingJsonLd(
    {
      ...completeCityJob,
      educationRequired:
        'Role: • Any one of: • Degree • Diploma • plus • 7 years experience',
    },
    'https://hodivo.app',
    activeNow,
  );
  assert.match(
    String(alternatives?.description),
    /Role: Any one of: Degree; Diploma; plus 7 years experience/,
  );
  assert.equal(jsonLd['@type'], 'JobPosting');
  assert.equal(jsonLd.datePosted, '2026-11-06');
  assert.equal(jsonLd.validThrough, '2026-12-11');
  assert.equal(jsonLd.employmentType, 'FULL_TIME');
  assert.deepEqual(jsonLd.baseSalary, {
    '@type': 'MonetaryAmount',
    currency: 'INR',
    value: {
      '@type': 'QuantitativeValue',
      minValue: 18000,
      maxValue: 56900,
      unitText: 'MONTH',
    },
  });
  assert.equal(jsonLd.totalJobOpenings, 1075);
  assert.match(
    String(jsonLd.description),
    /Matriculation \(10th\) or equivalent/,
  );
  assert.equal('educationRequirements' in jsonLd, false);
  assert.deepEqual(jsonLd.jobLocation, [
    {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'New Delhi',
        addressRegion: 'Delhi',
        addressCountry: 'IN',
      },
    },
    {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Bengaluru',
        addressRegion: 'Karnataka',
        addressCountry: 'IN',
      },
    },
    {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Bhopal',
        addressRegion: 'Madhya Pradesh',
        addressCountry: 'IN',
      },
    },
    {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Neyveli',
        addressRegion: 'Tamil Nadu',
        addressCountry: 'IN',
      },
    },
  ]);

  // State-only posting uses addressRegion (not addressLocality) with addressCountry: IN.
  const stateJob = jobPostingJsonLd(
    {
      ...completeCityJob,
      reviewedDetails: { locations: ['Uttar Pradesh'] },
    },
    'https://hodivo.app',
    activeNow,
  );
  assert.ok(stateJob);
  assert.deepEqual(stateJob.jobLocation, [
    {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressRegion: 'Uttar Pradesh',
        addressCountry: 'IN',
      },
    },
  ]);

  // All-India posting emits country-only PostalAddress without inventing city/region.
  const allIndiaJob = jobPostingJsonLd(
    {
      ...completeCityJob,
      reviewedDetails: { locations: ['All India (Zonal Railways)'] },
    },
    'https://hodivo.app',
    activeNow,
  );
  assert.ok(allIndiaJob);
  assert.deepEqual(allIndiaJob.jobLocation, [
    {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressCountry: 'IN',
      },
    },
  ]);

  // Confirmed fully remote job emits TELECOMMUTE + applicantLocationRequirements without bogus "Remote" PostalAddress.
  const remoteJob = jobPostingJsonLd(
    {
      ...completeCityJob,
      reviewedDetails: {
        locations: [],
        other_requirements: ['Fully remote within India'],
      },
    },
    'https://hodivo.app',
    activeNow,
  );
  assert.ok(remoteJob);
  assert.equal(remoteJob.jobLocationType, 'TELECOMMUTE');
  assert.deepEqual(remoteJob.applicantLocationRequirements, {
    '@type': 'Country',
    name: 'India',
  });
  assert.equal('jobLocation' in remoteJob, false);

  // Missing officialPostedDate omits incomplete JobPosting markup.
  assert.equal(
    jobPostingJsonLd(
      { ...completeCityJob, officialPostedDate: null },
      'https://hodivo.app',
      activeNow,
    ),
    null,
  );

  // Missing organization falls back to source.name, and omits JobPosting when neither exists.
  const sourceOrgJob = jobPostingJsonLd(
    {
      ...completeCityJob,
      organization: null,
      source: { name: 'Union Public Service Commission' },
    },
    'https://hodivo.app',
    activeNow,
  );
  assert.ok(sourceOrgJob);
  assert.deepEqual(sourceOrgJob.hiringOrganization, {
    '@type': 'Organization',
    name: 'Union Public Service Commission',
  });
  assert.equal(
    jobPostingJsonLd(
      { ...completeCityJob, organization: null },
      'https://hodivo.app',
      activeNow,
    ),
    null,
  );

  // Missing location (empty or omitted) omits incomplete JobPosting markup.
  assert.equal(
    jobPostingJsonLd(
      { ...completeCityJob, reviewedDetails: { locations: [] } },
      'https://hodivo.app',
      activeNow,
    ),
    null,
  );
  assert.equal(
    jobPostingJsonLd(
      {
        id: completeCityJob.id,
        postName: completeCityJob.postName,
        officialPostedDate: completeCityJob.officialPostedDate,
        applicationLastDate: completeCityJob.applicationLastDate,
      },
      'https://hodivo.app',
      activeNow,
    ),
    null,
  );

  // Expired job (deadline before today in IST) omits open JobPosting markup.
  assert.equal(
    jobPostingJsonLd(
      { ...completeCityJob, applicationLastDate: '2026-11-25' },
      'https://hodivo.app',
      activeNow,
    ),
    null,
  );
});

test('displayJobName drops the advertisement number only', () => {
  assert.equal(
    displayJobName('SRF [Advt. No. F.No.- A-30/120/2026-Admn-I (NDMA)]'),
    'SRF',
  );
  assert.equal(displayJobName('Operator (ES2)'), 'Operator (ES2)');
  assert.equal(
    displayJobName('Clerk [Post Code 26062] (Advt. No. 16/2026)'),
    'Clerk [Post Code 26062]',
  );
});

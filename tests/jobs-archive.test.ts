import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PUBLIC_SORT_OPTIONS,
  jobSearchParams,
  readJobFilters,
} from '../frontend/public-job-filters';
import {
  activeApplicationWhere,
  closedApplicationWhere,
} from '../src/lib/application-deadline';
import { buildSitemapEntries } from '../app/sitemap';
import {
  isJobApplicationClosed,
  jobDetailJsonLd,
  jobMetadata,
  jobPath,
  jobShareUrl,
} from '../components/jobs/job-sharing';
import { buildJobSlug } from '../src/lib/job-slug';
import {
  findJobHub,
  hubHeading,
  hubHref,
  hubMetadata,
  isHubRefined,
  parseHubRefineParams,
} from '../components/jobs/job-hubs';
import { JobDetailContent } from '../components/jobs/job-detail-content';

test('readJobFilters validates optional status and preserves default shape', () => {
  assert.deepEqual(readJobFilters(new URLSearchParams()), {
    q: '',
    qualification: '',
    sort: 'newest',
  });

  assert.deepEqual(readJobFilters(new URLSearchParams('status=closed')), {
    q: '',
    qualification: '',
    sort: 'newest',
    status: 'closed',
  });

  assert.equal(readJobFilters(new URLSearchParams('status=bogus')), null);
  assert.equal(
    readJobFilters(new URLSearchParams('status=open&status=closed')),
    null,
  );
});

test('jobSearchParams serializes non-open status and omits default open', () => {
  assert.equal(
    jobSearchParams({ q: '', qualification: '', sort: 'newest' }).toString(),
    'sort=newest',
  );
  assert.equal(
    jobSearchParams({
      q: '',
      qualification: '',
      sort: 'newest',
      status: 'open',
    }).toString(),
    'sort=newest',
  );
  assert.equal(
    jobSearchParams(
      {
        q: '',
        qualification: '',
        sort: 'newest',
        status: 'closed',
      },
      2,
    ).toString(),
    'sort=newest&status=closed&page=2',
  );
});

test('activeApplicationWhere and closedApplicationWhere share the same IST midnight cutoff', () => {
  const now = new Date('2026-11-30T10:00:00Z');
  const active = activeApplicationWhere(now);
  const closed = closedApplicationWhere(now);
  assert.deepEqual(active, {
    OR: [
      { applicationLastDate: null },
      { applicationLastDate: { gte: new Date('2026-11-30T00:00:00Z') } },
    ],
  });
  assert.deepEqual(closed, {
    applicationLastDate: { lt: new Date('2026-11-30T00:00:00Z') },
  });
});

test('buildSitemapEntries includes /jobs and /jobs/closed archive links', () => {
  const entries = buildSitemapEntries([], { origin: 'https://hodivo.app' });
  const urls = entries.map((e) => e.url);
  assert.ok(urls.includes('https://hodivo.app/jobs'));
  assert.ok(urls.includes('https://hodivo.app/jobs/closed'));
});

test('jobDetailJsonLd swaps expired jobs from JobPosting to Article + BreadcrumbList', () => {
  const now = new Date('2026-11-30T10:00:00Z');
  const activeSchemas = jobDetailJsonLd(
    {
      id: 'active-1',
      postName: 'RRB Junior Engineer 2026',
      organization: 'Railway Recruitment Board',
      officialPostedDate: '2026-11-01',
      applicationLastDate: '2026-12-10',
      reviewedDetails: { locations: ['All India'] },
    },
    'https://hodivo.app',
    now,
  );
  assert.deepEqual(
    activeSchemas.map((s) => s['@type']),
    ['JobPosting', 'BreadcrumbList'],
  );

  const expiredJob = {
    id: 'expired-1',
    postName: 'SSC MTS 2026',
    organization: 'Staff Selection Commission',
    officialPostedDate: '2026-10-01',
    applicationLastDate: '2026-11-20',
    reviewedDetails: { locations: ['All India'] },
  };
  assert.equal(isJobApplicationClosed(expiredJob, now), true);
  const expiredSchemas = jobDetailJsonLd(expiredJob, 'https://hodivo.app', now);
  assert.deepEqual(
    expiredSchemas.map((s) => s['@type']),
    ['Article', 'BreadcrumbList'],
  );
});

test('JobDetailContent renders closed notice without visible breadcrumb, tools links, and similar open jobs rail', (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: new Date('2026-11-30T10:00:00Z'),
  });
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        id: 'closed-job-1',
        postName: 'Past Constable Notification',
        organization: 'BSF',
        applicationLastDate: '2020-01-15',
        source: {
          name: 'BSF',
          applyUrl: 'https://rectt.bsf.gov.in/apply',
          notificationPdfUrl: 'https://rectt.bsf.gov.in/notice.pdf',
        },
      },
      similarJobs: [
        {
          id: 'open-1',
          postName: 'Open Head Constable 2026',
          organization: 'BSF',
          vacancies: 120,
          applicationLastDate: '2026-12-25',
          locations: ['New Delhi'],
          educationRequired: '12th Pass',
          payLevel: 'Level 4',
          popularityRank: 2,
          source: { name: 'BSF' },
        },
      ],
    }),
  );

  assert.doesNotMatch(markup, /aria-label="Breadcrumb"/);
  assert.match(markup, /Applications closed<\/span>/);
  assert.doesNotMatch(markup, /Active notice/);
  assert.match(markup, /Applications closed on 15 Jan 2020/);
  assert.match(
    markup,
    /<aside[^>]+aria-label="Application links">[\s\S]*?<nav[^>]+aria-label="Job actions"/,
  );
  assert.doesNotMatch(markup, /days? left|Closes today/i);
  assert.doesNotMatch(markup, /Apply on official site/);
  assert.match(markup, /View similar open jobs/);
  assert.match(markup, /href="#similar-jobs"/);
  assert.match(markup, /Scroll similar jobs left/);
  assert.match(markup, /Scroll similar jobs right/);
  assert.match(markup, /Form &amp; typing tools/);
  assert.match(markup, /href="\/jobs"/);
  assert.match(markup, /href="\/tools\/prepare-file"/);
  assert.match(markup, /href="\/typing"/);
  assert.match(markup, /href="\/typing\/exam"/);
  assert.match(markup, /href="\/jobs\/open-1"/);
  const similarCard = markup.match(
    /<a[^>]+href="\/jobs\/open-1"[^>]*>([\s\S]*?)<\/a>/,
  )?.[1];
  assert.ok(similarCard);
  assert.match(similarCard, /Open Head Constable 2026/);
  assert.match(similarCard, /120 vacancies/);
  assert.match(similarCard, /Last date 25 Dec 2026/);
  assert.match(similarCard, /New Delhi/);
  assert.match(similarCard, /BSF/);
  assert.match(similarCard, /Pay: Level 4/);
  assert.doesNotMatch(similarCard, /Qualification|12th Pass|Trending/);

  assert.ok(
    markup.indexOf('id="similar-jobs"') < markup.indexOf('id="prepare-tools"'),
  );
});

test('Level 3 hubs enforce anti-Soft-404 noindex when empty and dynamic IST year', () => {
  const gradHub = findJobHub('graduate');
  assert.ok(gradHub);
  assert.equal(
    hubHeading(gradHub, new Date('2026-12-31T18:29:00Z')),
    'Graduate Govt Jobs 2026',
  );
  assert.equal(
    hubHeading(gradHub, new Date('2026-12-31T18:31:00Z')),
    'Graduate Govt Jobs 2027',
  );

  const liveMeta = hubMetadata(
    gradHub,
    1,
    12,
    'https://hodivo.app',
    new Date('2026-11-30T00:00:00Z'),
  );
  assert.equal(
    liveMeta.alternates?.canonical,
    'https://hodivo.app/jobs/graduate',
  );
  assert.equal(liveMeta.robots, undefined);

  const emptyMeta = hubMetadata(
    gradHub,
    1,
    0,
    'https://hodivo.app',
    new Date('2026-11-30T00:00:00Z'),
  );
  assert.deepEqual(emptyMeta.robots, { index: false, follow: true });
  assert.equal(findJobHub('jammu')?.slug, 'jammu-and-kashmir');
  assert.equal(findJobHub('mba')?.slug, 'mba');
});

test('buildSitemapEntries includes only populated hubs and omits empty hubs', () => {
  const entries = buildSitemapEntries(
    [
      {
        id: 'guj-police-1',
        postName: 'Gujarat Police Constable 2026',
        organization: 'Gujarat Police Recruitment Board',
        vacancies: 1000,
        applicationLastDate: '2026-12-20',
        educationRequired: '12th pass (HSC)',
        source: { name: 'GPRB' },
      },
    ],
    {
      origin: 'https://hodivo.app',
      now: new Date('2026-11-30T00:00:00Z'),
    },
  );
  const urls = entries.map((entry) => entry.url);
  assert.ok(urls.includes('https://hodivo.app/jobs/latest'));
  assert.ok(urls.includes('https://hodivo.app/jobs/closing-soon'));
  assert.ok(urls.includes('https://hodivo.app/jobs/12th-pass'));
  assert.ok(urls.includes('https://hodivo.app/jobs/police'));
  assert.ok(urls.includes('https://hodivo.app/jobs/gujarat'));
  assert.ok(!urls.includes('https://hodivo.app/jobs/mizoram'));
  assert.ok(!urls.includes('https://hodivo.app/jobs/phd'));
});

test('State filter and 2-pill sort work cleanly across Home and hubs', () => {
  assert.deepEqual(
    PUBLIC_SORT_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label })),
    [
      { value: 'newest', label: 'Top' },
      { value: 'soonest', label: 'Closing soon' },
    ],
  );
  assert.deepEqual(readJobFilters(new URLSearchParams('sort=popular')), {
    q: '',
    qualification: '',
    sort: 'popular',
  });

  assert.deepEqual(readJobFilters(new URLSearchParams('state=bihar')), {
    q: '',
    qualification: '',
    sort: 'newest',
    state: 'Bihar',
  });
  assert.deepEqual(readJobFilters(new URLSearchParams('state=')), {
    q: '',
    qualification: '',
    sort: 'newest',
  });
  assert.equal(readJobFilters(new URLSearchParams('state=unknown')), null);
  assert.equal(
    jobSearchParams({
      q: '',
      qualification: 'DIPLOMA',
      sort: 'soonest',
      state: 'Jammu and Kashmir',
    }).toString(),
    'sort=soonest&qualification=DIPLOMA&state=Jammu+and+Kashmir',
  );

  const jkHub = findJobHub('jammu');
  const diplomaHub = findJobHub('diploma');
  assert.ok(jkHub && diplomaHub);

  const jkRefine = parseHubRefineParams(jkHub, { state: 'Bihar' });
  assert.equal(jkRefine.state, 'Jammu and Kashmir');
  assert.equal(isHubRefined(jkHub, jkRefine), false);

  const dipRefine = parseHubRefineParams(diplomaHub, { state: 'bihar' });
  assert.equal(dipRefine.state, 'Bihar');
  assert.equal(isHubRefined(diplomaHub, dipRefine), true);
  assert.equal(hubHref(diplomaHub, dipRefine), '/jobs/diploma?state=Bihar');
});

test('Level 4 readable slugs avoid collisions, strip parenthetical noise, and wire canonicals/sitemap', () => {
  const s1 = buildJobSlug({
    id: 'cmwsjv6b00001ems0luufoh42',
    postName: 'Special Tiger Guard',
    officialPostedDate: '2026-10-01',
  });
  const s2 = buildJobSlug({
    id: 'cmwod2og00002ems099887766',
    postName: 'Special Tiger Guard',
    officialPostedDate: '2026-10-01',
  });
  assert.equal(s1, 'special-tiger-guard-2026-luufoh42');
  assert.equal(s2, 'special-tiger-guard-2026-99887766');
  assert.notEqual(s1, s2);

  const longSlug = buildJobSlug({
    id: 'cmwsjresy000eems0usvdaqll',
    postName:
      'APPSC Group-II Services (471 Executive + 249 Non-Executive across 30 Post Codes)',
    applicationLastDate: '2026-12-11',
  });
  assert.equal(longSlug, 'appsc-group-ii-services-2026-usvdaqll');

  assert.equal(
    jobPath('cmwsjresy000eems0usvdaqll', longSlug),
    `/jobs/${longSlug}`,
  );
  assert.equal(
    jobPath('cmwsjresy000eems0usvdaqll', null),
    '/jobs/cmwsjresy000eems0usvdaqll',
  );
  assert.equal(
    jobShareUrl('cmwsjresy000eems0usvdaqll', 'https://hodivo.app', longSlug),
    `https://hodivo.app/jobs/${longSlug}`,
  );

  const meta = jobMetadata(
    {
      id: 'cmwsjresy000eems0usvdaqll',
      slug: longSlug,
      postName: 'APPSC Group-II Services',
      source: { name: 'APPSC' },
    },
    'https://hodivo.app',
  );
  assert.equal(
    meta.alternates?.canonical,
    `https://hodivo.app/jobs/${longSlug}`,
  );

  const entries = buildSitemapEntries(
    [
      {
        id: 'cmwsjresy000eems0usvdaqll',
        slug: longSlug,
        postName: 'APPSC Group-II Services',
        organization: 'APPSC',
        vacancies: 720,
        applicationLastDate: '2027-12-11',
        educationRequired: 'Graduation',
        source: { name: 'APPSC' },
      },
    ],
    'https://hodivo.app',
    new Date('2026-11-30T10:00:00Z'),
  );
  assert.ok(
    entries.some((e) => e.url === `https://hodivo.app/jobs/${longSlug}`),
  );
});

test('/jobs page reuses the home All Jobs catalog UI while keeping open-directory metadata', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(
    new URL('../app/jobs/page.tsx', import.meta.url),
    'utf8',
  );
  assert.match(
    source,
    /import \{ HomeCatalogPage \} from '@\/components\/jobs\/home-catalog-page'/,
  );
  assert.match(
    source,
    /<HomeCatalogPage searchParams=\{props\.searchParams\} basePath="\/jobs" \/>/,
  );
  assert.match(source, /jobsArchiveMetadata\('open'/);
});

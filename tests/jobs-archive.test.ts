import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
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
} from '../components/jobs/job-sharing';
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

test('JobDetailContent renders closed notice, breadcrumb, tools links, and similar open jobs rail', () => {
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
          educationRequired: '12th Pass',
          source: { name: 'BSF' },
        },
      ],
    }),
  );

  assert.match(markup, /Applications closed · Deadline was 15 Jan 2020/);
  assert.match(markup, /Applications closed on 15 Jan 2020/);
  assert.doesNotMatch(markup, /Apply now/);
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
  assert.ok(
    markup.indexOf('id="similar-jobs"') < markup.indexOf('id="prepare-tools"'),
  );
});

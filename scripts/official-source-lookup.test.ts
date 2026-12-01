import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  runBoundedOfficialLookup,
  type FetchedPage,
} from '../src/lib/official-source-lookup.js';
import type { ExistingNoticeSource } from '../src/lib/notice-identity-matcher.js';
import type { ExistingNoticePost } from '../src/lib/post-identity-matcher.js';

const EXISTING_SOURCES: ExistingNoticeSource[] = [
  {
    id: 'src_dsssb_06',
    noticeKey: 'advt:dsssb:06-2026',
    issuer: 'DSSSB',
    advertisementNumber: '06/2026',
  },
];

const EXISTING_POSTS: ExistingNoticePost[] = [
  {
    id: 'post_je_elec_1',
    postName: 'Junior Engineer (Electrical)',
    postCode: null,
    vacancies: 185,
    applicationLastDate: '2026-12-11',
  },
];

test('1. end-to-end: third-party lead -> official HTML section -> verified postCode 809/26 -> same Post.id', async () => {
  const pages: Record<string, FetchedPage> = {
    'https://www.sarkariresult.com/dsssb-je-06-2026': {
      finalUrl: 'https://www.sarkariresult.com/dsssb-je-06-2026',
      contentType: 'text/html',
      body: '<html><body><a href="https://dsssb.delhi.gov.in/notices/advt-06-2026">Official Notice</a></body></html>',
    },
    'https://dsssb.delhi.gov.in/notices/advt-06-2026': {
      finalUrl: 'https://dsssb.delhi.gov.in/notices/advt-06-2026',
      contentType: 'text/html',
      body: `<html><body>
        <h1>DSSSB Vacancy Notice Advt. No. 06/2026</h1>
        <table>
          <tr><th>Post Code</th><th>Designation</th><th>Vacancies</th><th>Closing Date</th></tr>
          <tr><td>809/26</td><td>Junior Engineer (Electrical)</td><td>185</td><td>2026-12-11</td></tr>
          <tr><td>812/26</td><td>Junior Engineer (Civil)</td><td>90</td><td>2026-12-31</td></tr>
        </table>
      </body></html>`,
    },
  };

  const report = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in', 'dsssbonline.nic.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [
        { url: 'https://www.sarkariresult.com/dsssb-je-06-2026' },
      ],
      fetchPage: async (url) => pages[url] ?? null,
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'DSSSB',
        advertisementNumber: '06/2026',
        fullPostDesignation: 'Junior Engineer (Electrical)',
        postCode: '809/26',
        sourceUrl,
        pageOrSection,
        excerpt: '809/26 | Junior Engineer (Electrical) | 185 | 2026-12-11',
      }),
    },
  });

  assert.equal(report.decision.outcome, 'update');
  assert.equal(report.decision.postId, 'post_je_elec_1');
  assert.deepEqual(report.decision.proposedUpdates, { postCode: '809-26' });
  assert.equal(
    report.officialUrlChecked,
    'https://dsssb.delhi.gov.in/notices/advt-06-2026',
  );
});

test('2. multiple third-party sites agreeing without any official page stays unresolved', async () => {
  let aiCalled = false;
  const report = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [
        { url: 'https://www.sarkariresult.com/dsssb-je' },
        { url: 'https://testbook.com/dsssb-je' },
      ],
      fetchPage: async (url) => ({
        finalUrl: url,
        contentType: 'text/html',
        body: '<html><body><p>Post Code 809/26 Junior Engineer (Electrical)</p></body></html>',
      }),
      proposeFromOfficialSection: async () => {
        aiCalled = true;
        return null;
      },
    },
  });

  assert.equal(aiCalled, false);
  assert.equal(report.decision.outcome, 'unresolved');
  assert.equal(report.decision.reason, 'no_official_source_found');
});

test('3. official page linking only to a PDF returns unresolved with pdf_only_source', async () => {
  const report = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [
        { url: 'https://dsssb.delhi.gov.in/notices/advt-06-2026' },
      ],
      fetchPage: async (url) => ({
        finalUrl: url,
        contentType: 'text/html',
        body: '<html><body><h1>Advt 06/2026</h1><a href="/files/advt_06_2026.pdf">Download PDF</a></body></html>',
      }),
      proposeFromOfficialSection: async () => null,
    },
  });

  assert.equal(report.sawPdfOnly, true);
  assert.equal(report.decision.outcome, 'unresolved');
  assert.equal(report.decision.reason, 'pdf_only_source');
});

test('4. lookup stops cleanly when fetch budget is exhausted', async () => {
  const report = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    budget: { maxSearchAttempts: 1, maxPageFetches: 2 },
    adapters: {
      search: async () => [
        { url: 'https://a.example.com/1' },
        { url: 'https://b.example.com/2' },
        { url: 'https://c.example.com/3' },
      ],
      fetchPage: async (url) => ({
        finalUrl: url,
        contentType: 'text/html',
        body: '<html><body>No links</body></html>',
      }),
      proposeFromOfficialSection: async () => null,
    },
  });

  assert.equal(report.searchAttempts, 1);
  assert.equal(report.pageFetches, 2);
  assert.equal(report.decision.outcome, 'unresolved');
  assert.equal(report.decision.reason, 'lookup_budget_exhausted');
});

test('5. official HTML page with wrong advt (07/2026) cannot propose an update for 06/2026', async () => {
  const report = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [
        { url: 'https://dsssb.delhi.gov.in/notices/advt-07-2026' },
      ],
      fetchPage: async (url) => ({
        finalUrl: url,
        contentType: 'text/html',
        body: `<html><body>
          <h1>DSSSB Vacancy Notice Advt. No. 07/2026</h1>
          <table><tr><td>909/26</td><td>Junior Engineer (Electrical)</td></tr></table>
        </body></html>`,
      }),
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'DSSSB',
        advertisementNumber: '06/2026',
        fullPostDesignation: 'Junior Engineer (Electrical)',
        postCode: '909/26',
        sourceUrl,
        pageOrSection,
        excerpt: '909/26 | Junior Engineer (Electrical)',
      }),
    },
  });

  assert.equal(report.decision.outcome, 'unresolved');
  assert.equal(report.decision.reason, 'advt_number_not_in_evidence');
});

test('6. issuer HTML notice -> linked official application portal -> verified deadline for same Post.id', async () => {
  const issuerUrl = 'https://dsssb.delhi.gov.in/notices/advt-06-2026';
  const portalUrl = 'https://apply-portal.nic-cloud.in/dsssb/advt-06-2026';
  const pages: Record<string, FetchedPage> = {
    [issuerUrl]: {
      finalUrl: issuerUrl,
      contentType: 'text/html',
      body: `<html><body>
        <h1>DSSSB Vacancy Notice Advt. No. 06/2026</h1>
        <p>Apply online at our official portal: <a href="${portalUrl}">Apply Online Portal</a></p>
        <table>
          <tr><td>809/26</td><td>Junior Engineer (Electrical)</td></tr>
        </table>
      </body></html>`,
    },
    [portalUrl]: {
      finalUrl: portalUrl,
      contentType: 'text/html',
      body: `<html><body>
        <h1>DSSSB Online Application Portal — Advt. No. 06/2026</h1>
        <p>Closing date for all posts under Advt. No. 06/2026: 2026-12-20 (Exam Date: 2027-01-15)</p>
      </body></html>`,
    },
  };

  const report = await runBoundedOfficialLookup({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      existingLastDate: null,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['applicationLastDate'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [{ url: issuerUrl }],
      fetchPage: async (url) => pages[url] ?? null,
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => {
        if (sourceUrl !== portalUrl) return null;
        return {
          issuingAuthority: 'DSSSB',
          advertisementNumber: '06/2026',
          fullPostDesignation: 'Junior Engineer (Electrical)',
          applicationLastDate: '2026-12-20',
          appliesToAllPostsInNotice: true,
          sourceUrl,
          pageOrSection,
          excerpt:
            'Closing date for all posts under Advt. No. 06/2026: 2026-12-20 (Exam Date: 2027-01-15)',
        };
      },
    },
  });

  assert.equal(report.decision.outcome, 'update');
  assert.equal(report.decision.postId, 'post_je_elec_1');
  assert.deepEqual(report.decision.proposedUpdates, {
    applicationLastDate: '2026-12-20',
    currentDocumentDate: null,
  });
  assert.equal(report.officialUrlChecked, portalUrl);
  assert.deepEqual(report.officialProvenance, {
    verifiedIssuer: 'DSSSB',
    authorityBasis: 'linked_from_official_page',
    linkingOfficialPageUrl: issuerUrl,
  });
});

test('6b. third-party site linking to an unverified portal cannot establish trust', async () => {
  const thirdPartyUrl = 'https://www.sarkariresult.com/dsssb-je-06-2026';
  const unverifiedPortalUrl =
    'https://apply-portal.nic-cloud.in/dsssb/advt-06-2026';
  let portalFetched = false;

  const report = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['applicationLastDate'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [{ url: thirdPartyUrl }],
      fetchPage: async (url) => {
        if (url === unverifiedPortalUrl) {
          portalFetched = true;
        }
        return {
          finalUrl: url,
          contentType: 'text/html',
          body: `<html><body><a href="${unverifiedPortalUrl}">Apply Online</a></body></html>`,
        };
      },
      proposeFromOfficialSection: async () => null,
    },
  });

  assert.equal(portalFetched, false);
  assert.equal(report.decision.outcome, 'unresolved');
  assert.equal(report.decision.reason, 'no_official_source_found');
});

test('7a. rejected first page fetch does not stop lookup when a later lead succeeds', async () => {
  const brokenUrl = 'https://dsssb.delhi.gov.in/notices/broken';
  const goodUrl = 'https://dsssb.delhi.gov.in/notices/advt-06-2026';

  const report = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [{ url: brokenUrl }, { url: goodUrl }],
      fetchPage: async (url) => {
        if (url === brokenUrl) {
          throw new Error('ECONNRESET');
        }
        return {
          finalUrl: goodUrl,
          contentType: 'text/html',
          body: `<html><body>
            <h1>DSSSB Vacancy Notice Advt. No. 06/2026</h1>
            <table><tr><td>809/26</td><td>Junior Engineer (Electrical)</td></tr></table>
          </body></html>`,
        };
      },
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'DSSSB',
        advertisementNumber: '06/2026',
        fullPostDesignation: 'Junior Engineer (Electrical)',
        postCode: '809/26',
        sourceUrl,
        pageOrSection,
        excerpt: '809/26 | Junior Engineer (Electrical)',
      }),
    },
  });

  assert.equal(report.decision.outcome, 'update');
  assert.equal(report.decision.postId, 'post_je_elec_1');
  assert.deepEqual(report.decision.proposedUpdates, { postCode: '809-26' });
});

test('7b. stalled search or model call stops within total time budget and returns retryable unresolved', async () => {
  const neverResolves = <T>() => new Promise<T>(() => {});

  const startedAt = Date.now();
  const searchTimeoutReport = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    budget: { totalTimeoutMs: 40, fetchTimeoutMs: 20 },
    adapters: {
      search: () => neverResolves(),
      fetchPage: async () => null,
      proposeFromOfficialSection: async () => null,
    },
  });
  const elapsedMs = Date.now() - startedAt;

  assert.ok(elapsedMs < 500, `expected bounded timeout, took ${elapsedMs}ms`);
  assert.equal(searchTimeoutReport.decision.outcome, 'unresolved');
  assert.equal(searchTimeoutReport.decision.reason, 'lookup_timeout');

  const modelTimeoutReport = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    budget: { totalTimeoutMs: 40, fetchTimeoutMs: 20 },
    adapters: {
      search: async () => [
        { url: 'https://dsssb.delhi.gov.in/notices/advt-06-2026' },
      ],
      fetchPage: async (url) => ({
        finalUrl: url,
        contentType: 'text/html',
        body: '<html><body><h1>Advt. No. 06/2026</h1><table><tr><td>809/26</td><td>Junior Engineer (Electrical)</td></tr></table></body></html>',
      }),
      proposeFromOfficialSection: () => neverResolves(),
    },
  });

  assert.equal(modelTimeoutReport.decision.outcome, 'unresolved');
  assert.equal(modelTimeoutReport.decision.reason, 'lookup_timeout');
});

test('8. preserves advt identity, paragraph deadline outside table, and target row beyond 4,000 chars within model budget', async () => {
  const fillerRows = Array.from(
    { length: 60 },
    (_, i) =>
      `<tr><td>${100 + i}/26</td><td>Assistant Clerk Grade ${i + 1} Department of Administrative Reforms</td><td>10</td><td>2026-12-01</td></tr>`,
  ).join('\n');

  const html = `<html><body>
    <h1>DSSSB Vacancy Notice Advt. No. 06/2026</h1>
    <p>Important Dates: Closing date for all posts under Advt. No. 06/2026: 2026-12-20. Tentative Exam Date: 2027-01-15.</p>
    <table>
      <tr><th>Post Code</th><th>Designation</th><th>Vacancies</th><th>Closing Date</th></tr>
      ${fillerRows}
      <tr><td>809/26</td><td>Junior Engineer (Electrical)</td><td>185</td><td>2026-12-20</td></tr>
      <tr><td>812/26</td><td>Junior Engineer (Civil)</td><td>90</td><td>2026-12-31</td></tr>
    </table>
  </body></html>`;

  assert.ok(html.indexOf('Junior Engineer (Electrical)') > 4_000);

  let observedModelText = '';
  const report = await runBoundedOfficialLookup({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      existingLastDate: null,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['applicationLastDate'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    budget: { maxModelTextChars: 1_500 },
    adapters: {
      search: async () => [
        { url: 'https://dsssb.delhi.gov.in/notices/advt-06-2026' },
      ],
      fetchPage: async (url) => ({
        finalUrl: url,
        contentType: 'text/html',
        body: html,
      }),
      proposeFromOfficialSection: async ({
        sourceUrl,
        pageOrSection,
        text,
      }) => {
        observedModelText = text;
        if (
          !text.includes('06/2026') ||
          !text.includes('Junior Engineer (Electrical)') ||
          !text.includes('2026-12-20')
        ) {
          return null;
        }
        return {
          issuingAuthority: 'DSSSB',
          advertisementNumber: '06/2026',
          fullPostDesignation: 'Junior Engineer (Electrical)',
          applicationLastDate: '2026-12-20',
          appliesToAllPostsInNotice: true,
          sourceUrl,
          pageOrSection,
          excerpt:
            'Important Dates: Closing date for all posts under Advt. No. 06/2026: 2026-12-20. Tentative Exam Date: 2027-01-15.',
        };
      },
    },
  });

  assert.ok(observedModelText.length > 0);
  assert.ok(observedModelText.length <= 1_500);
  assert.ok(observedModelText.includes('Closing date'));
  assert.ok(observedModelText.includes('Junior Engineer (Electrical)'));
  assert.equal(report.decision.outcome, 'update');
  assert.equal(report.decision.postId, 'post_je_elec_1');
  assert.deepEqual(report.decision.proposedUpdates, {
    applicationLastDate: '2026-12-20',
    currentDocumentDate: null,
  });
});

test('9. issuer-linked portal redirecting to an unverified host B returns unresolved', async () => {
  const issuerUrl = 'https://dsssb.delhi.gov.in/notices/advt-06-2026';
  const portalA = 'https://apply-portal.nic-cloud.in/dsssb/advt-06-2026';
  const unverifiedHostB =
    'https://unverified-host-b.example/dsssb/advt-06-2026';

  const pages: Record<string, FetchedPage> = {
    [issuerUrl]: {
      finalUrl: issuerUrl,
      contentType: 'text/html',
      body: `<html><body>
        <h1>DSSSB Vacancy Notice Advt. No. 06/2026</h1>
        <p><a href="${portalA}">Apply Online Portal</a></p>
      </body></html>`,
    },
    [portalA]: {
      finalUrl: unverifiedHostB,
      contentType: 'text/html',
      body: `<html><body>
        <h1>DSSSB Online Application Portal — Advt. No. 06/2026</h1>
        <p>Closing date for all posts under Advt. No. 06/2026: 2026-12-20</p>
      </body></html>`,
    },
  };

  const report = await runBoundedOfficialLookup({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      existingLastDate: null,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['applicationLastDate'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [{ url: issuerUrl }],
      fetchPage: async (url) => pages[url] ?? null,
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => {
        if (sourceUrl !== unverifiedHostB) return null;
        return {
          issuingAuthority: 'DSSSB',
          advertisementNumber: '06/2026',
          fullPostDesignation: 'Junior Engineer (Electrical)',
          applicationLastDate: '2026-12-20',
          appliesToAllPostsInNotice: true,
          sourceUrl,
          pageOrSection,
          excerpt:
            'Closing date for all posts under Advt. No. 06/2026: 2026-12-20',
        };
      },
    },
  });

  assert.equal(report.decision.outcome, 'unresolved');
});

test('10a. search finds portal before issuer notice (already fetched) -> issuer confirms link -> reuses cached response without re-fetching', async () => {
  const issuerUrl = 'https://dsssb.delhi.gov.in/notices/advt-06-2026';
  const portalUrl = 'https://apply-portal.nic-cloud.in/dsssb/advt-06-2026';
  const fetchCounts: Record<string, number> = {};

  const pages: Record<string, FetchedPage> = {
    [portalUrl]: {
      finalUrl: portalUrl,
      contentType: 'text/html',
      body: `<html><body>
        <h1>DSSSB Online Application Portal — Advt. No. 06/2026</h1>
        <p>Closing date for all posts under Advt. No. 06/2026: 2026-12-20</p>
      </body></html>`,
    },
    [issuerUrl]: {
      finalUrl: issuerUrl,
      contentType: 'text/html',
      body: `<html><body>
        <h1>DSSSB Vacancy Notice Advt. No. 06/2026</h1>
        <p><a href="${portalUrl}">Apply Online Portal</a></p>
      </body></html>`,
    },
  };

  const report = await runBoundedOfficialLookup({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      existingLastDate: null,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['applicationLastDate'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [{ url: portalUrl }, { url: issuerUrl }],
      fetchPage: async (url) => {
        fetchCounts[url] = (fetchCounts[url] ?? 0) + 1;
        return pages[url] ?? null;
      },
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => {
        if (sourceUrl !== portalUrl) return null;
        return {
          issuingAuthority: 'DSSSB',
          advertisementNumber: '06/2026',
          fullPostDesignation: 'Junior Engineer (Electrical)',
          applicationLastDate: '2026-12-20',
          appliesToAllPostsInNotice: true,
          sourceUrl,
          pageOrSection,
          excerpt:
            'Closing date for all posts under Advt. No. 06/2026: 2026-12-20',
        };
      },
    },
  });

  assert.equal(fetchCounts[portalUrl], 1);
  assert.equal(report.pageFetches, 2);
  assert.equal(report.decision.outcome, 'update');
  assert.equal(report.decision.postId, 'post_je_elec_1');
  assert.deepEqual(report.decision.proposedUpdates, {
    applicationLastDate: '2026-12-20',
    currentDocumentDate: null,
  });
  assert.deepEqual(report.officialProvenance, {
    verifiedIssuer: 'DSSSB',
    authorityBasis: 'linked_from_official_page',
    linkingOfficialPageUrl: issuerUrl,
  });
});

test('10b. search queues portal before issuer confirms it -> queued entry upgraded with issuer provenance', async () => {
  const issuerUrl = 'https://dsssb.delhi.gov.in/notices/advt-06-2026';
  const portalUrl = 'https://apply-portal.nic-cloud.in/dsssb/advt-06-2026';

  const pages: Record<string, FetchedPage> = {
    [issuerUrl]: {
      finalUrl: issuerUrl,
      contentType: 'text/html',
      body: `<html><body>
        <h1>DSSSB Vacancy Notice Advt. No. 06/2026</h1>
        <p><a href="${portalUrl}">Apply Online Portal</a></p>
      </body></html>`,
    },
    [portalUrl]: {
      finalUrl: portalUrl,
      contentType: 'text/html',
      body: `<html><body>
        <h1>DSSSB Online Application Portal — Advt. No. 06/2026</h1>
        <p>Closing date for all posts under Advt. No. 06/2026: 2026-12-20</p>
      </body></html>`,
    },
  };

  const report = await runBoundedOfficialLookup({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      existingLastDate: null,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['applicationLastDate'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    adapters: {
      search: async () => [{ url: issuerUrl }, { url: portalUrl }],
      fetchPage: async (url) => pages[url] ?? null,
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => {
        if (sourceUrl !== portalUrl) return null;
        return {
          issuingAuthority: 'DSSSB',
          advertisementNumber: '06/2026',
          fullPostDesignation: 'Junior Engineer (Electrical)',
          applicationLastDate: '2026-12-20',
          appliesToAllPostsInNotice: true,
          sourceUrl,
          pageOrSection,
          excerpt:
            'Closing date for all posts under Advt. No. 06/2026: 2026-12-20',
        };
      },
    },
  });

  assert.equal(report.pageFetches, 2);
  assert.equal(report.decision.outcome, 'update');
  assert.equal(report.decision.postId, 'post_je_elec_1');
  assert.deepEqual(report.officialProvenance, {
    verifiedIssuer: 'DSSSB',
    authorityBasis: 'linked_from_official_page',
    linkingOfficialPageUrl: issuerUrl,
  });
});

test('11. stalled first fetch cancels via signal and continues to later valid official lead within total budget', async () => {
  const stalledUrl = 'https://dsssb.delhi.gov.in/notices/stalled';
  const goodUrl = 'https://dsssb.delhi.gov.in/notices/advt-06-2026';
  let stalledSignalAborted = false;

  const report = await runBoundedOfficialLookup({
    knownNotice: { issuer: 'DSSSB', advertisementNumber: '06/2026' },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    trustedOfficialHosts: ['dsssb.delhi.gov.in'],
    existingSources: EXISTING_SOURCES,
    existingPostsInNotice: EXISTING_POSTS,
    budget: { fetchTimeoutMs: 30, totalTimeoutMs: 400 },
    adapters: {
      search: async () => [{ url: stalledUrl }, { url: goodUrl }],
      fetchPage: async (url, options) => {
        if (url === stalledUrl) {
          return new Promise<FetchedPage | null>(() => {
            options.signal?.addEventListener('abort', () => {
              stalledSignalAborted = true;
            });
          });
        }
        return {
          finalUrl: goodUrl,
          contentType: 'text/html',
          body: `<html><body>
            <h1>DSSSB Vacancy Notice Advt. No. 06/2026</h1>
            <table><tr><td>809/26</td><td>Junior Engineer (Electrical)</td></tr></table>
          </body></html>`,
        };
      },
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'DSSSB',
        advertisementNumber: '06/2026',
        fullPostDesignation: 'Junior Engineer (Electrical)',
        postCode: '809/26',
        sourceUrl,
        pageOrSection,
        excerpt: '809/26 | Junior Engineer (Electrical)',
      }),
    },
  });

  assert.equal(stalledSignalAborted, true);
  assert.equal(report.decision.outcome, 'update');
  assert.equal(report.decision.postId, 'post_je_elec_1');
  assert.deepEqual(report.decision.proposedUpdates, { postCode: '809-26' });
});

const IBPS_PORTAL_URL = 'https://ibpsreg.ibps.in/iebsrdaug26/';
const IBPS_ADVT = 'HRM/DM/SRD/2026-27/04';
const IBPS_EXISTING_SOURCES: ExistingNoticeSource[] = [
  {
    id: 'src_exim_srd_04',
    noticeKey: 'advt:exim-bank:hrm-dm-srd-2026-27-04',
    issuer: 'EXIM Bank',
    advertisementNumber: IBPS_ADVT,
  },
];
const IBPS_EXISTING_POSTS: ExistingNoticePost[] = [
  {
    id: 'post_exim_dm_1',
    postName: 'Deputy Manager (Information Technology)',
    postCode: null,
    vacancies: 5,
    applicationLastDate: null,
  },
];

function buildIbpsPortalHtml(advtNumber: string): string {
  return `<html><body>
    <h1>EXIM Bank Recruitment — Advt. No. ${advtNumber}</h1>
    <table>
      <tr><th>Event</th><th>Date</th></tr>
      <tr><td>Commencement of on-line registration of application</td><td>01/10/2026</td></tr>
      <tr><td>Closure of registration of application</td><td>21/10/2026</td></tr>
      <tr><td>Closure for editing application details</td><td>21/10/2026</td></tr>
      <tr><td>Last date for printing your application</td><td>05/11/2026</td></tr>
      <tr><td>Online Fee Payment</td><td>01/10/2026 to 21/10/2026</td></tr>
    </table>
  </body></html>`;
}

test('12a. IBPS portal fixture: accepts Closure of registration of application (21/10/2026) for same Post.id', async () => {
  const report = await runBoundedOfficialLookup({
    knownNotice: {
      issuer: 'EXIM Bank',
      advertisementNumber: IBPS_ADVT,
      existingLastDate: null,
    },
    knownPost: {
      id: 'post_exim_dm_1',
      postName: 'Deputy Manager (Information Technology)',
      postCode: null,
    },
    missingOrDisputedFields: ['applicationLastDate'],
    trustedOfficialHosts: ['ibpsreg.ibps.in'],
    existingSources: IBPS_EXISTING_SOURCES,
    existingPostsInNotice: IBPS_EXISTING_POSTS,
    adapters: {
      search: async () => [{ url: IBPS_PORTAL_URL }],
      fetchPage: async () => ({
        finalUrl: IBPS_PORTAL_URL,
        contentType: 'text/html',
        body: buildIbpsPortalHtml(IBPS_ADVT),
      }),
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        fullPostDesignation: 'Deputy Manager (Information Technology)',
        applicationLastDate: '2026-10-21',
        appliesToAllPostsInNotice: true,
        sourceUrl,
        pageOrSection,
        excerpt: 'Closure of registration of application | 21/10/2026',
      }),
    },
  });

  assert.equal(report.decision.outcome, 'update');
  assert.equal(report.decision.postId, 'post_exim_dm_1');
  assert.deepEqual(report.decision.proposedUpdates, {
    applicationLastDate: '2026-10-21',
    currentDocumentDate: null,
  });
  assert.equal(report.decision.evidence.sourceUrl, IBPS_PORTAL_URL);
  assert.equal(
    report.decision.evidence.excerpt,
    'Closure of registration of application | 21/10/2026',
  );
});

test('12b. IBPS portal fixture: rejects Last date for printing your application (05/11/2026) as closing date', async () => {
  const report = await runBoundedOfficialLookup({
    knownNotice: {
      issuer: 'EXIM Bank',
      advertisementNumber: IBPS_ADVT,
      existingLastDate: null,
    },
    knownPost: {
      id: 'post_exim_dm_1',
      postName: 'Deputy Manager (Information Technology)',
      postCode: null,
    },
    missingOrDisputedFields: ['applicationLastDate'],
    trustedOfficialHosts: ['ibpsreg.ibps.in'],
    existingSources: IBPS_EXISTING_SOURCES,
    existingPostsInNotice: IBPS_EXISTING_POSTS,
    adapters: {
      search: async () => [{ url: IBPS_PORTAL_URL }],
      fetchPage: async () => ({
        finalUrl: IBPS_PORTAL_URL,
        contentType: 'text/html',
        body: buildIbpsPortalHtml(IBPS_ADVT),
      }),
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        fullPostDesignation: 'Deputy Manager (Information Technology)',
        applicationLastDate: '2026-11-05',
        appliesToAllPostsInNotice: true,
        sourceUrl,
        pageOrSection,
        excerpt: 'Last date for printing your application | 05/11/2026',
      }),
    },
  });

  assert.equal(report.decision.outcome, 'unresolved');
});

test('12c. IBPS portal fixture: rejects same table when page heading has a different advertisement number', async () => {
  const report = await runBoundedOfficialLookup({
    knownNotice: {
      issuer: 'EXIM Bank',
      advertisementNumber: IBPS_ADVT,
      existingLastDate: null,
    },
    knownPost: {
      id: 'post_exim_dm_1',
      postName: 'Deputy Manager (Information Technology)',
      postCode: null,
    },
    missingOrDisputedFields: ['applicationLastDate'],
    trustedOfficialHosts: ['ibpsreg.ibps.in'],
    existingSources: IBPS_EXISTING_SOURCES,
    existingPostsInNotice: IBPS_EXISTING_POSTS,
    adapters: {
      search: async () => [{ url: IBPS_PORTAL_URL }],
      fetchPage: async () => ({
        finalUrl: IBPS_PORTAL_URL,
        contentType: 'text/html',
        body: buildIbpsPortalHtml('HRM/DM/SRD/2026-27/99'),
      }),
      proposeFromOfficialSection: async ({ sourceUrl, pageOrSection }) => ({
        issuingAuthority: 'EXIM Bank',
        advertisementNumber: IBPS_ADVT,
        fullPostDesignation: 'Deputy Manager (Information Technology)',
        applicationLastDate: '2026-10-21',
        appliesToAllPostsInNotice: true,
        sourceUrl,
        pageOrSection,
        excerpt: 'Closure of registration of application | 21/10/2026',
      }),
    },
  });

  assert.equal(report.decision.outcome, 'unresolved');
  assert.equal(report.decision.reason, 'advt_number_not_in_evidence');
});

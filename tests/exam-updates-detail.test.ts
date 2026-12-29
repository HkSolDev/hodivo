import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import { tsImport } from 'tsx/esm/api';
import type { ExamUpdateDetail } from '../components/exam-updates/exam-updates-data';

const {
  ExamUpdateDetailView,
}: typeof import('../components/exam-updates/exam-updates-detail') =
  await tsImport('../components/exam-updates/exam-updates-detail.tsx', {
    parentURL: import.meta.url,
    tsconfig: 'tsconfig.next.json',
  });

const {
  examUpdateArticleJsonLd,
  examUpdateDetailMetadata,
}: typeof import('../components/exam-updates/exam-updates-data') =
  await tsImport('../components/exam-updates/exam-updates-data.ts', {
    parentURL: import.meta.url,
    tsconfig: 'tsconfig.next.json',
  });

function makeDetail(
  overrides: Partial<ExamUpdateDetail> = {},
): ExamUpdateDetail {
  return {
    id: 'res-1',
    slug: 'kvs-select-panel-2025',
    kind: 'RESULT',
    scope: 'RECRUITMENT_WIDE',
    stage: 'FINAL_RESULT',
    title: 'KVS PGT Select Panel 2025',
    summary: 'Official final select panel published by KVS.',
    officialNoticeUrl: 'https://kvsangathan.nic.in/select-panel.pdf',
    officialPublishedAt: '2026-11-14T00:00:00.000Z',
    verifiedAt: '2026-11-14T12:00:00.000Z',
    status: 'PUBLISHED',
    publishedAt: '2026-11-16T00:00:00.000Z',
    recruitment: {
      title: 'KVS Recruitment',
      cycleLabel: '2025',
      advertisementNumber: 'KVS/2025/01',
    },
    details: {
      listType: 'SELECT_PANEL',
      lists: [
        {
          label: 'Select panel PDF',
          url: 'https://kvsangathan.nic.in/select-panel.pdf',
          postId: null,
          region: null,
        },
      ],
      nextStage: 'Document verification',
      nextStepDeadline: '2026-11-30T00:00:00.000Z',
      nextSteps: [
        'Report with original certificates at the allotted regional office.',
      ],
      provisionalConditions: ['Subject to document verification.'],
      scorecard: {
        url: 'https://kvsangathan.nic.in/scorecard',
        opensAt: '2026-11-16T00:00:00.000Z',
        closesAt: '2026-11-23T00:00:00.000Z',
      },
      cutoffUrl: 'https://kvsangathan.nic.in/cutoff.pdf',
    },
    relatedJobs: [],
    ...overrides,
  };
}

test('Exam update Article JSON-LD uses update fields and omits missing datePublished', () => {
  const update = makeDetail();
  const article = examUpdateArticleJsonLd(update, 'https://hodivo.app');
  assert.deepEqual(article, {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: update.title,
    description: update.summary,
    datePublished: update.publishedAt,
    mainEntityOfPage: `https://hodivo.app/exam-updates/${update.slug}`,
    author: {
      '@type': 'Organization',
      name: 'Hodivo',
      url: 'https://hodivo.app',
    },
    publisher: {
      '@type': 'Organization',
      name: 'Hodivo',
      url: 'https://hodivo.app',
    },
  });
  assert.equal('dateModified' in article, false);

  const withoutDate = examUpdateArticleJsonLd(
    makeDetail({ publishedAt: null }),
    'https://hodivo.app',
  );
  assert.equal('datePublished' in withoutDate, false);
  assert.equal('dateModified' in withoutDate, false);
  assert.equal(
    withoutDate.mainEntityOfPage,
    `https://hodivo.app/exam-updates/${update.slug}`,
  );
});

test('Exam update metadata keeps notice qualifiers within the branded title budget', () => {
  const titles = ['Model', 'Final'].map((qualifier) => {
    const update = makeDetail({
      title: `RPSC RAS Prelims 2026 Official ${qualifier} Answer Key Available on the Commission Website`,
      recruitment: {
        title:
          'Rajasthan State and Subordinate Services Combined Competitive Examination',
        cycleLabel: '2026',
      },
    });
    const metadata = examUpdateDetailMetadata(update, 'https://hodivo.app');
    const expected = `RPSC RAS Prelims 2026 Official ${qualifier} Answer Key`;
    assert.equal(metadata.title, expected);
    assert.equal(metadata.openGraph?.title, `${expected} | Hodivo`);
    assert.equal(metadata.twitter?.title, metadata.openGraph?.title);
    assert.equal(metadata.description, update.summary);
    assert.equal(
      metadata.alternates?.canonical,
      `https://hodivo.app/exam-updates/${update.slug}`,
    );
    assert.equal(metadata.robots, undefined);
    assert.ok(`${metadata.title} | Hodivo`.length <= 69);
    return metadata.title;
  });
  assert.equal(new Set(titles).size, 2);
});

test('Legacy answer-key titles preserve the year and notice qualifier when shortened', () => {
  for (const qualifier of ['Final', 'Provisional']) {
    const metadata = examUpdateDetailMetadata(
      makeDetail({
        title: `Rajasthan Public Service Commission RAS Preliminary Examination 2026 Official ${qualifier} Answer Key Released`,
      }),
    );
    assert.match(
      String(metadata.title),
      new RegExp(`2026 Official ${qualifier} Answer Key`),
    );
    assert.ok(`${metadata.title} | Hodivo`.length <= 69);
  }
});

test('Exam update metadata keeps full city-slip and exam-date titles intact instead of truncating the middle', () => {
  const citySlip =
    'UPPSC Medical Officer (2,158 Posts) Screening Exam City Intimation Slip 2026 Released';
  const citySlipMeta = examUpdateDetailMetadata(
    makeDetail({
      title: citySlip,
      recruitment: {
        title:
          'UPPSC Medical Officer (Ayurvedic & Unani) Screening Examination 2026',
        cycleLabel: '2026',
      },
    }),
  );
  assert.equal(citySlipMeta.title, citySlip);

  const examDates =
    'RRB NTPC Undergraduate (CEN 07/2026) CBT-1 Exam Dates Announced (2–11 January 2027)';
  const examDatesMeta = examUpdateDetailMetadata(
    makeDetail({
      title: examDates,
      recruitment: {
        title:
          'RRB NTPC Undergraduate (10+2) Recruitment (CEN 07/2026 — 1,688 Posts)',
        cycleLabel: '2026',
      },
    }),
  );
  assert.equal(examDatesMeta.title, examDates);
});

test('Exam update metadata does not repeat an identical recruitment title', () => {
  const metadata = examUpdateDetailMetadata(
    makeDetail({ title: 'KVS Recruitment' }),
  );
  assert.equal(metadata.title, 'KVS Recruitment');

  const trimmed = examUpdateDetailMetadata(
    makeDetail({
      title: '   ',
      recruitment: {
        ...makeDetail().recruitment,
        title: '  KVS Recruitment  ',
      },
    }),
  );
  assert.equal(trimmed.title, 'KVS Recruitment');
});

test('Exam update metadata preserves recruitment context for short titles', () => {
  const metadata = examUpdateDetailMetadata(
    makeDetail({ title: 'Final Result' }),
  );
  assert.equal(metadata.title, 'Final Result — KVS Recruitment');
});

test('Exam update metadata uses the stored SEO title when present', () => {
  const metadata = examUpdateDetailMetadata(
    makeDetail({
      title: 'JKSSB Constable Armed Answer Key 2026 Out (20 Dec)',
      seoTitle: 'JKSSB Constable Answer Key 2026 Out (20 Dec)',
    }),
    'https://hodivo.app',
  );
  assert.equal(metadata.title, 'JKSSB Constable Answer Key 2026 Out (20 Dec)');
  assert.equal(
    metadata.openGraph?.title,
    'JKSSB Constable Answer Key 2026 Out (20 Dec) | Hodivo',
  );
  assert.equal(metadata.twitter?.title, metadata.openGraph?.title);
  assert.equal(
    metadata.alternates?.canonical,
    'https://hodivo.app/exam-updates/kvs-select-panel-2025',
  );
  assert.match(
    JSON.stringify(metadata.openGraph?.images),
    /kvs-select-panel-2025\/share-image/,
  );
  assert.deepEqual(metadata.twitter?.images, metadata.openGraph?.images);
});

test('Blank stored SEO titles fall back to the generated metadata title', () => {
  const metadata = examUpdateDetailMetadata(
    makeDetail({ title: 'Final Result', seoTitle: '   ' }),
  );
  assert.equal(metadata.title, 'Final Result — KVS Recruitment');
});

test('Result detail orders title, readable stage and official date, official action, then What to do next', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, { update: makeDetail() }),
  );

  assert.match(html, /Final result/);
  assert.doesNotMatch(html, /FINAL_RESULT/);
  assert.match(html, /14 Nov 2026/);
  assert.doesNotMatch(html, /Added to Hodivo/);
  assert.match(html, /<details[^>]*><summary>What to do next<\/summary>/);
  assert.doesNotMatch(
    html,
    /<details[^>]*open[^>]*><summary>What to do next<\/summary>/,
  );
  assert.match(html, /30 Nov 2026/);
  assert.match(html, /Report with original certificates/);
  assert.match(
    html,
    /<details[^>]*open[^>]*><summary>Notice information<\/summary>/,
  );
  assert.match(html, /data-community-placement="exam-update-detail"/);
  assert.doesNotMatch(html, /<h2>Update details<\/h2>/);
  assert.doesNotMatch(html, /<h2>Result details<\/h2>/);
  assert.doesNotMatch(html, /<h2>Supporting links<\/h2>/);

  const titlePos = html.indexOf('KVS PGT Select Panel 2025</h1>');
  const actionPos = html.indexOf('https://kvsangathan.nic.in/select-panel.pdf');
  const nextPos = html.indexOf('What to do next');
  assert.ok(
    titlePos > -1 && actionPos > titlePos,
    'Official action should follow title',
  );
  const scorecardLink =
    /href="https:\/\/kvsangathan\.nic\.in\/scorecard"[^>]*>Scorecard \(16 Nov 2026 – 23 Nov 2026\)/.exec(
      html,
    );
  assert.ok(
    scorecardLink,
    'Scorecard should link to the official URL and show its availability window',
  );
  assert.ok(
    scorecardLink.index > actionPos,
    'Scorecard should follow the primary result link',
  );
  const communityPos = html.indexOf(
    'data-community-placement="exam-update-detail"',
  );
  assert.ok(
    communityPos > scorecardLink.index && nextPos > communityPos,
    'Community prompt should follow official actions and appear before next steps',
  );
});

test('Result detail handles portal-only result and Added to Hodivo date fallback', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        stage: 'CBT result',
        officialPublishedAt: null,
        publishedAt: '2026-11-18T00:00:00.000Z',
        details: {
          lists: [],
          portalUrl: 'https://bsf.gov.in/results-portal',
          nextStage: 'Phase III',
          nextStepDeadline: '2026-12-05T00:00:00.000Z',
          nextSteps: ['Download Phase III call letter from the portal.'],
        },
      }),
    }),
  );

  assert.match(html, /CBT result/);
  assert.match(html, /Added to Hodivo · 18 Nov 2026/);
  assert.match(
    html,
    /href="https:\/\/bsf\.gov\.in\/results-portal"[^>]*>Check result/,
  );
  assert.match(html, /What to do next/);
  assert.match(html, /Phase III/);
  assert.match(html, /5 Dec 2026/);
});

test('Result detail preserves post and region labels for multiple lists', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        title: 'DSSSB Result (Post Code 06/24)',
        details: {
          lists: [
            {
              label: 'Select List PDF',
              url: 'https://dsssb.delhi.gov.in/east.pdf',
              postId: '06/24',
              region: 'Eastern Region',
            },
            {
              label: 'Reserve List PDF',
              url: 'https://dsssb.delhi.gov.in/west.pdf',
              postId: '06/24',
              region: 'Western Region',
            },
          ],
        },
      }),
    }),
  );

  assert.match(html, /Select List PDF · Eastern Region/);
  assert.match(html, /Reserve List PDF · Western Region/);
  assert.match(html, /href="https:\/\/dsssb\.delhi\.gov\.in\/east\.pdf"/);
  assert.match(html, /href="https:\/\/dsssb\.delhi\.gov\.in\/west\.pdf"/);
});

test('Result detail omits What to do next when no next action is announced and keeps official notice accessible', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        stage: null,
        details: {
          lists: [],
          portalUrl: null,
          nextStage: null,
          nextStepDeadline: null,
          nextSteps: null,
          provisionalConditions: [],
        },
      }),
    }),
  );

  assert.doesNotMatch(html, /What to do next/);
  assert.match(
    html,
    /href="https:\/\/kvsangathan\.nic\.in\/select-panel\.pdf"/,
  );
  assert.match(html, /Official notice/);
});

test('Admit card detail view uses the unified layout with open toggles', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        kind: 'ADMIT_CARD',
        stage: 'Tier 1',
        title: 'SSC CGL Tier 1 Admit Card',
        officialPublishedAt: null,
        publishedAt: '2026-11-20T00:00:00.000Z',
        details: {
          availability: 'AVAILABLE',
          portalUrl: 'https://ssc.gov.in/login',
          officialHelpUrl: 'https://ssc.gov.in/help',
          releaseRule: '4 days before exam',
          schedule: '1–15 Dec 2026',
          requiredDocuments: ['Printed admit card', 'Photo ID'],
          reportingInstructions: 'Report 60 minutes before gate close.',
          instructions: 'Carry two passport photos.',
          notes: 'Regional portals open separately.',
        },
      }),
    }),
  );

  assert.match(html, /Admit card/);
  assert.match(html, /Tier 1/);
  assert.match(html, /Added to Hodivo · 20 Nov 2026/);
  assert.match(
    html,
    /href="https:\/\/ssc\.gov\.in\/login"[^>]*>Download admit card/,
  );
  assert.match(html, /href="https:\/\/ssc\.gov\.in\/help"[^>]*>Official help/);
  assert.match(html, /Official notice/);
  assert.match(
    html,
    /<details[^>]*open[^>]*><summary>What to do next<\/summary>/,
  );
  assert.match(html, /4 days before exam/);
  assert.match(html, /Printed admit card, Photo ID/);
  assert.match(html, /Carry two passport photos\./);
  assert.match(
    html,
    /<details[^>]*open[^>]*><summary>Notice information<\/summary>/,
  );
  assert.match(html, /Regional portals open separately\./);
  assert.doesNotMatch(html, /<h2>Update details<\/h2>/);
  assert.doesNotMatch(html, /<h2>Admit card details<\/h2>/);
});

test('City details view omits What to do next when no instructions are present', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        kind: 'CITY_DETAILS',
        stage: 'CBT',
        title: 'SSC CGL Exam City Intimation',
        details: {
          portalUrl: 'https://ssc.gov.in/city',
        },
      }),
    }),
  );

  assert.match(html, /City details/);
  assert.match(
    html,
    /href="https:\/\/ssc\.gov\.in\/city"[^>]*>City details portal/,
  );
  assert.doesNotMatch(html, /What to do next/);
  assert.match(
    html,
    /<details[^>]*open[^>]*><summary>Notice information<\/summary>/,
  );
});

test('Explore this recruitment orders same-recruitment follow-up before View recruitment details and consolidates Related jobs', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        id: 'upd-res-1',
        recruitmentId: 'rec-kvs-2025',
        recruitment: {
          id: 'rec-kvs-2025',
          title: 'KVS Recruitment',
          cycleLabel: '2025',
          advertisementNumber: 'KVS/2025',
        },
        relatedUpdates: [
          {
            id: 'upd-unrelated',
            slug: 'ssc-other-admit-card',
            kind: 'ADMIT_CARD',
            scope: 'RECRUITMENT_WIDE',
            stage: 'TIER_2',
            title: 'SSC Unrelated Admit Card',
            summary: 'Wrong recruitment.',
            officialNoticeUrl: 'https://ssc.gov.in/other.pdf',
            officialPublishedAt: '2026-11-20T00:00:00.000Z',
            verifiedAt: '2026-11-20T01:00:00.000Z',
            status: 'PUBLISHED',
            publishedAt: '2026-11-20T02:00:00.000Z',
            recruitment: {
              id: 'rec-ssc-other',
              title: 'SSC Other',
              cycleLabel: '2025',
            },
          },
          {
            id: 'upd-dv-2',
            slug: 'kvs-dv-call-letter-2025',
            kind: 'ADMIT_CARD',
            scope: 'RECRUITMENT_WIDE',
            stage: 'DOCUMENT_VERIFICATION',
            title: 'KVS Document Verification Call Letter 2025',
            summary: 'Download DV call letter.',
            officialNoticeUrl: 'https://kvsangathan.nic.in/dv.pdf',
            officialPublishedAt: '2026-11-18T00:00:00.000Z',
            verifiedAt: '2026-11-18T01:00:00.000Z',
            status: 'PUBLISHED',
            publishedAt: '2026-11-18T02:00:00.000Z',
            recruitment: {
              id: 'rec-kvs-2025',
              title: 'KVS Recruitment',
              cycleLabel: '2025',
            },
          },
        ],
        relatedJobs: [
          {
            id: 'job-kvs-1',
            slug: 'kvs-pgt-recruitment-2025',
            postName: 'KVS PGT Recruitment 2025',
            organization: 'Kendriya Vidyalaya Sangathan',
            publishedAt: '2026-01-10T00:00:00.000Z',
          },
        ],
      }),
    }),
  );

  assert.match(html, /<h2[^>]*>Explore this recruitment<\/h2>/);
  assert.doesNotMatch(html, /<h2>Related jobs<\/h2>/);
  assert.doesNotMatch(html, /SSC Unrelated Admit Card/);
  assert.match(html, /href="\/exam-updates\/kvs-dv-call-letter-2025"/);
  assert.match(html, /KVS Document Verification Call Letter 2025/);
  assert.match(html, /href="\/jobs\/kvs-pgt-recruitment-2025"/);
  assert.match(html, /KVS PGT Recruitment 2025/);
  assert.ok(
    html.indexOf('KVS Document Verification Call Letter 2025') <
      html.indexOf('KVS PGT Recruitment 2025'),
    'follow-up update should appear before recruitment details link',
  );
});

test('Explore this recruitment prefers a newer correction over an older admit card, and caps job links at 2', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        id: 'upd-res-1',
        officialPublishedAt: '2026-11-14T00:00:00.000Z',
        recruitmentId: 'rec-kvs-2025',
        recruitment: {
          id: 'rec-kvs-2025',
          title: 'KVS Recruitment',
          cycleLabel: '2025',
        },
        relatedUpdates: [
          {
            id: 'upd-old-admit',
            slug: 'kvs-old-cbt-admit-card',
            kind: 'ADMIT_CARD',
            scope: 'RECRUITMENT_WIDE',
            stage: 'CBT',
            title: 'KVS CBT Admit Card 2025 (Older)',
            summary: 'Old admit card.',
            officialNoticeUrl: 'https://kvsangathan.nic.in/old-admit.pdf',
            officialPublishedAt: '2026-09-01T00:00:00.000Z',
            verifiedAt: '2026-09-01T01:00:00.000Z',
            status: 'PUBLISHED',
            publishedAt: '2026-09-01T02:00:00.000Z',
            recruitment: {
              id: 'rec-kvs-2025',
              title: 'KVS Recruitment',
              cycleLabel: '2025',
            },
          },
          {
            id: 'upd-correction',
            slug: 'kvs-select-panel-corrigendum',
            kind: 'RESULT',
            scope: 'RECRUITMENT_WIDE',
            stage: 'FINAL_RESULT',
            supersedesUpdateId: 'upd-res-1',
            title: 'KVS PGT Select Panel 2025 — Corrigendum',
            summary: 'Revised panel.',
            officialNoticeUrl: 'https://kvsangathan.nic.in/corrigendum.pdf',
            officialPublishedAt: '2026-11-18T00:00:00.000Z',
            verifiedAt: '2026-11-18T01:00:00.000Z',
            status: 'PUBLISHED',
            publishedAt: '2026-11-18T02:00:00.000Z',
            recruitment: {
              id: 'rec-kvs-2025',
              title: 'KVS Recruitment',
              cycleLabel: '2025',
            },
          },
        ],
        relatedJobs: [
          {
            id: 'job-1',
            slug: 'kvs-pgt-1',
            postName: 'KVS PGT Biology',
            organization: 'KVS',
            publishedAt: '2026-01-10T00:00:00.000Z',
          },
          {
            id: 'job-2',
            slug: 'kvs-pgt-2',
            postName: 'KVS PGT Chemistry',
            organization: 'KVS',
            publishedAt: '2026-01-10T00:00:00.000Z',
          },
          {
            id: 'job-3',
            slug: 'kvs-pgt-3',
            postName: 'KVS PGT Physics',
            organization: 'KVS',
            publishedAt: '2026-01-10T00:00:00.000Z',
          },
        ],
      }),
    }),
  );

  assert.match(html, /KVS PGT Select Panel 2025 — Corrigendum/);
  assert.doesNotMatch(html, /KVS CBT Admit Card 2025 \(Older\)/);
  assert.match(html, /KVS PGT Biology/);
  assert.match(html, /KVS PGT Chemistry/);
  assert.doesNotMatch(html, /KVS PGT Physics/);
});

test('Explore this recruitment shows an earlier admit card even without a newer follow-up', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        id: 'upd-res-1',
        stage: 'CBT',
        officialPublishedAt: '2026-11-14T00:00:00.000Z',
        recruitmentId: 'rec-kvs-2025',
        relatedUpdates: [
          {
            id: 'upd-old-admit',
            slug: 'kvs-old-cbt-admit-card',
            kind: 'ADMIT_CARD',
            scope: 'RECRUITMENT_WIDE',
            stage: 'CBT',
            title: 'KVS CBT Admit Card 2025 (Older)',
            summary: 'Old admit card.',
            officialNoticeUrl: 'https://kvsangathan.nic.in/old-admit.pdf',
            officialPublishedAt: '2026-09-01T00:00:00.000Z',
            verifiedAt: '2026-09-01T01:00:00.000Z',
            status: 'PUBLISHED',
            publishedAt: '2026-09-01T02:00:00.000Z',
            recruitment: {
              id: 'rec-kvs-2025',
              title: 'KVS Recruitment',
              cycleLabel: '2025',
            },
          },
        ],
        relatedJobs: [
          {
            id: 'job-1',
            slug: 'kvs-pgt-2025',
            postName: 'KVS PGT 2025',
            organization: 'KVS',
            publishedAt: '2026-01-10T00:00:00.000Z',
          },
        ],
      }),
    }),
  );

  assert.match(html, /KVS CBT Admit Card 2025 \(Older\)/);
  assert.match(html, /KVS PGT 2025/);
});

test('Explore this recruitment does not promote a late-imported notice without a newer official date', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        id: 'upd-res-1',
        officialPublishedAt: '2026-11-14T00:00:00.000Z',
        publishedAt: '2026-11-15T00:00:00.000Z',
        recruitmentId: 'rec-kvs-2025',
        relatedUpdates: [
          {
            id: 'upd-late-import',
            slug: 'kvs-late-imported-admit-card',
            kind: 'ADMIT_CARD',
            scope: 'RECRUITMENT_WIDE',
            stage: 'CBT',
            title: 'KVS CBT Admit Card (Late Import)',
            summary: 'Imported late without official date.',
            officialNoticeUrl: 'https://kvsangathan.nic.in/late-admit.pdf',
            officialPublishedAt: null,
            verifiedAt: '2026-11-20T01:00:00.000Z',
            status: 'PUBLISHED',
            publishedAt: '2026-11-20T02:00:00.000Z',
            recruitment: {
              id: 'rec-kvs-2025',
              title: 'KVS Recruitment',
              cycleLabel: '2025',
            },
          },
        ],
        relatedJobs: [],
      }),
    }),
  );

  assert.doesNotMatch(html, /KVS CBT Admit Card \(Late Import\)/);
  assert.doesNotMatch(html, /Explore this recruitment/);
});

test('Stage 3: shows one free next-stage paper when verified examKey and stage match, and omits wrong-stage or unmatched papers', () => {
  const matchedHtml = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        id: 'upd-chsl-t1',
        slug: 'ssc-chsl-tier-1-result-2025',
        stage: 'TIER_1',
        title: 'SSC CHSL Tier I Result 2025',
        recruitment: {
          id: 'rec-chsl-2025',
          identityKey: 'ssc:chsl:2025',
          title: 'SSC CHSL',
          cycleLabel: '2025',
        },
        details: {
          portalUrl: 'https://ssc.gov.in/chsl-result',
          nextStage: 'Tier II',
        },
      }),
      freePaper: {
        id: 'paper-chsl-t2-2024',
        examKey: 'ssc-chsl',
        slug: 'ssc-chsl-tier-2-2024',
        examName: 'SSC CHSL',
        title: 'SSC CHSL Tier II 2024 Official Paper',
        year: 2024,
        stageOrPaper: 'Tier II',
        answerKeyStatus: 'FINAL',
      },
    }),
  );

  assert.match(matchedHtml, /Practice for Tier II/);
  assert.match(matchedHtml, /Tier II previous-year papers/);
  assert.match(matchedHtml, /href="\/papers\/ssc-chsl\/ssc-chsl-tier-2-2024"/);

  const wrongStageHtml = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        id: 'upd-chsl-t1',
        stage: 'TIER_1',
        title: 'SSC CHSL Tier I Result 2025',
        recruitment: {
          id: 'rec-chsl-2025',
          identityKey: 'ssc:chsl:2025',
          title: 'SSC CHSL',
          cycleLabel: '2025',
        },
        details: {
          portalUrl: 'https://ssc.gov.in/chsl-result',
          nextStage: 'Tier II',
        },
      }),
      freePaper: {
        id: 'paper-chsl-t1-2024',
        examKey: 'ssc-chsl',
        slug: 'ssc-chsl-tier-1-2024',
        examName: 'SSC CHSL',
        title: 'SSC CHSL Tier I 2024 Official Paper',
        year: 2024,
        stageOrPaper: 'Tier I',
        answerKeyStatus: 'FINAL',
      },
    }),
  );

  assert.doesNotMatch(wrongStageHtml, /Practice for/);
  assert.doesNotMatch(wrongStageHtml, /ssc-chsl-tier-1-2024/);
});

test('Stage 4: renders the standard Recommended study resources card (Test series + Amazon books) on Result and Admit Card pages', () => {
  const mixedRecommendation = {
    mode: 'MIXED' as const,
    primary: {
      id: 'ssc-chsl-t2-examatlas',
      provider: 'ExamAtlas',
      providerKey: 'examatlas' as const,
      resourceType: 'TEST_SERIES' as const,
      title: 'SSC CHSL Tier II Mock Test Series',
      url: 'https://examatlas.com/ssc-chsl',
      isSearchFallback: false,
    },
    contextualSearch: {
      id: 'amazon-fallback',
      provider: 'Amazon',
      providerKey: 'amazon' as const,
      resourceType: 'BOOK' as const,
      title: 'SSC CHSL Previous Year Papers & Books',
      url: 'https://www.amazon.in/s?k=ssc+chsl&tag=hodivo-21',
      isSearchFallback: true,
    },
  };

  const resultHtml = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        id: 'upd-chsl-t1',
        slug: 'ssc-chsl-tier-1-result-2025',
        stage: 'TIER_1',
        title: 'SSC CHSL Tier I Result 2025',
      }),
      paidRecommendation: mixedRecommendation,
    }),
  );

  assert.match(resultHtml, /Recommended study resources/);
  assert.match(resultHtml, /Mock tests/);
  assert.match(resultHtml, /SSC CHSL Tier II Mock Test Series/);
  assert.match(resultHtml, /ExamAtlas/);
  assert.match(resultHtml, /Previous year papers/);
  assert.match(resultHtml, /SSC CHSL Previous Year Papers &amp; Books/);
  assert.match(resultHtml, /Check previous year papers/);

  const admitCardHtml = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        kind: 'ADMIT_CARD',
        stage: 'PRELIMS',
        title: 'IBPS RRB Office Assistant Prelims Admit Card 2026',
        details: { portalUrl: 'https://ibpsreg.ibps.in' },
      }),
      paidRecommendation: mixedRecommendation,
    }),
  );

  assert.match(admitCardHtml, /Recommended study resources/);
  assert.match(admitCardHtml, /SSC CHSL Tier II Mock Test Series/);
});

test('Recommended jobs and papers show concrete clickable items when no direct recruitment links exist', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        relatedUpdates: [],
        relatedJobs: [],
      }),
      recommendedJobs: [
        {
          id: 'job-rrb-1',
          slug: 'rrb-ntpc-2026',
          postName: 'RRB NTPC Graduate Posts 2026',
          organization: 'Railway Recruitment Board',
          educationRequired: 'Graduate',
          locations: ['All India'],
          applicationLastDate: '2027-01-08T00:00:00.000Z',
        },
      ],
      recommendedPaperHubs: [
        {
          examKey: 'rrb-ntpc',
          examName: 'RRB NTPC',
          paperCount: 12,
          latestYear: 2025,
          href: '/papers/rrb-ntpc',
        },
      ],
    }),
  );

  assert.doesNotMatch(html, /Explore this recruitment/);
  assert.match(html, /Recommended open jobs/);
  assert.equal(
    (html.match(/aria-label="Scroll similar jobs right"/g) ?? []).length,
    2,
  );
  assert.match(html, /RRB NTPC Graduate Posts 2026/);
  assert.match(html, /href="\/jobs\/rrb-ntpc-2026"/);
  assert.match(html, /Previous-year papers/);
  assert.match(html, /RRB NTPC/);
  assert.match(html, /href="\/papers\/rrb-ntpc"/);
  assert.doesNotMatch(html, /Free on Hodivo/);
});

test('Explore this recruitment renders with only a linked job and hides when both links are absent', () => {
  const onlyJobHtml = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        relatedUpdates: [],
        relatedJobs: [
          {
            id: 'job-1',
            slug: 'kvs-pgt-2025',
            postName: 'KVS PGT 2025',
            organization: 'KVS',
            publishedAt: '2026-01-10T00:00:00.000Z',
          },
        ],
      }),
    }),
  );
  assert.match(onlyJobHtml, /<h2[^>]*>Explore this recruitment<\/h2>/);
  assert.match(onlyJobHtml, /KVS PGT 2025/);
  assert.match(onlyJobHtml, /href="\/jobs\/kvs-pgt-2025"/);

  const neitherHtml = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        relatedUpdates: [],
        relatedJobs: [],
      }),
    }),
  );
  assert.doesNotMatch(neitherHtml, /Explore this recruitment/);
  assert.doesNotMatch(neitherHtml, /Related jobs/);
});

test('IBPS SPL-XVI interview call letter shows earlier mains result as Earlier in this recruitment without self-links', () => {
  const interviewUpdate = makeDetail({
    id: 'cmxlbjm07000n01mxohvrhw74',
    slug: 'ibps-crp-spl-xvi-2026-interview-call-letter',
    recruitmentId: 'cmxg4mxu9000101sargxyqgsc',
    kind: 'ADMIT_CARD',
    scope: 'RECRUITMENT_WIDE',
    stage: 'INTERVIEW',
    title:
      'IBPS Specialist Officers (CRP SPL-XVI) Interview Call Letter 2026 Released',
    summary: 'Interview call letter released.',
    officialNoticeUrl: 'https://www.ibps.in/index.php/specialist-officers-xvi/',
    officialPublishedAt: '2026-12-11T18:30:00.000Z',
    publishedAt: '2026-12-13T04:03:27.654Z',
    recruitment: {
      id: 'cmxg4mxu9000101sargxyqgsc',
      identityKey: 'ibps-crp-spl-xvi-2026',
      issuerKey: 'ibps',
      title:
        'IBPS Common Recruitment Process for Specialist Officers (CRP SPL-XVI)',
      cycleLabel: '2026-2027',
      advertisementNumber: 'CRP SPL-XVI',
    },
    relatedJobs: [],
    relatedUpdates: [
      {
        id: 'cmxlbjm07000n01mxohvrhw74-dup',
        slug: 'ibps-crp-spl-xvi-2026-interview-call-letter',
        kind: 'ADMIT_CARD',
        scope: 'RECRUITMENT_WIDE',
        stage: 'INTERVIEW',
        title: 'Duplicate self by slug',
        summary: 'Self',
        officialNoticeUrl:
          'https://www.ibps.in/index.php/specialist-officers-xvi/',
        officialPublishedAt: '2026-12-11T18:30:00.000Z',
        verifiedAt: '2026-12-13T03:49:00.000Z',
        status: 'PUBLISHED',
        publishedAt: '2026-12-13T04:03:27.654Z',
        recruitment: {
          id: 'cmxg4mxu9000101sargxyqgsc',
          title:
            'IBPS Common Recruitment Process for Specialist Officers (CRP SPL-XVI)',
          cycleLabel: '2026-2027',
        },
      },
      {
        id: 'cmxg4mya8000201saz6st856m',
        slug: 'ibps-crp-spl-xvi-mains-result-2026',
        kind: 'RESULT',
        scope: 'RECRUITMENT_WIDE',
        stage: 'MAINS',
        title:
          'IBPS Specialist Officer CRP-SPL-XVI Main Examination Result Status Released',
        summary: 'Mains result status.',
        officialNoticeUrl:
          'https://www.ibps.in/index.php/result-status-of-online-main-examination-for-crp-spl-xvi/',
        officialPublishedAt: '2026-12-07T18:30:00.000Z',
        verifiedAt: '2026-12-09T12:42:00.000Z',
        status: 'PUBLISHED',
        publishedAt: '2026-12-09T12:51:15.338Z',
        recruitment: {
          id: 'cmxg4mxu9000101sargxyqgsc',
          title:
            'IBPS Common Recruitment Process for Specialist Officers (CRP SPL-XVI)',
          cycleLabel: '2026-2027',
        },
      },
      {
        id: 'dup-mains-id',
        slug: 'ibps-crp-spl-xvi-mains-result-2026',
        kind: 'RESULT',
        scope: 'RECRUITMENT_WIDE',
        stage: 'MAINS',
        title: 'Duplicate Mains Result',
        summary: 'Duplicate',
        officialNoticeUrl:
          'https://www.ibps.in/index.php/result-status-of-online-main-examination-for-crp-spl-xvi/',
        officialPublishedAt: '2026-12-07T18:30:00.000Z',
        verifiedAt: '2026-12-09T12:42:00.000Z',
        status: 'PUBLISHED',
        publishedAt: '2026-12-09T12:51:15.338Z',
        recruitment: {
          id: 'cmxg4mxu9000101sargxyqgsc',
          title:
            'IBPS Common Recruitment Process for Specialist Officers (CRP SPL-XVI)',
          cycleLabel: '2026-2027',
        },
      },
    ],
  });

  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, { update: interviewUpdate }),
  );

  assert.match(html, /<h2[^>]*>Earlier in this recruitment<\/h2>/);
  assert.match(
    html,
    /href="\/exam-updates\/ibps-crp-spl-xvi-mains-result-2026"/,
  );
  assert.doesNotMatch(
    html,
    /href="\/exam-updates\/ibps-crp-spl-xvi-2026-interview-call-letter"/,
  );
  assert.doesNotMatch(html, /Duplicate Mains Result/);
});

test('Result page shows most recent matching earlier admit card labeled Previous admit card', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        id: 'res-mains-1',
        slug: 'ibps-spl-xvi-mains-result',
        recruitmentId: 'rec-spl-xvi',
        kind: 'RESULT',
        scope: 'RECRUITMENT_WIDE',
        stage: 'MAINS',
        officialPublishedAt: '2026-12-08T00:00:00.000Z',
        recruitment: {
          id: 'rec-spl-xvi',
          title: 'IBPS SPL-XVI',
          cycleLabel: '2026',
        },
        relatedUpdates: [
          {
            id: 'admit-older',
            slug: 'ibps-spl-xvi-mains-admit-older',
            kind: 'ADMIT_CARD',
            scope: 'RECRUITMENT_WIDE',
            stage: 'MAINS',
            title: 'IBPS SPL-XVI Mains Admit Card (Notice 1)',
            summary: 'First notice.',
            officialNoticeUrl: 'https://ibps.in/admit-1',
            officialPublishedAt: '2026-11-20T00:00:00.000Z',
            verifiedAt: '2026-11-20T01:00:00.000Z',
            status: 'PUBLISHED',
            publishedAt: '2026-11-20T02:00:00.000Z',
            recruitment: {
              id: 'rec-spl-xvi',
              title: 'IBPS SPL-XVI',
              cycleLabel: '2026',
            },
          },
          {
            id: 'admit-recent',
            slug: 'ibps-spl-xvi-mains-admit-recent',
            kind: 'ADMIT_CARD',
            scope: 'RECRUITMENT_WIDE',
            stage: 'MAINS',
            title: 'IBPS SPL-XVI Mains Call Letter (Revised)',
            summary: 'Revised call letter.',
            officialNoticeUrl: 'https://ibps.in/admit-2',
            officialPublishedAt: '2026-11-28T00:00:00.000Z',
            verifiedAt: '2026-11-28T01:00:00.000Z',
            status: 'PUBLISHED',
            publishedAt: '2026-11-28T02:00:00.000Z',
            recruitment: {
              id: 'rec-spl-xvi',
              title: 'IBPS SPL-XVI',
              cycleLabel: '2026',
            },
          },
        ],
      }),
    }),
  );

  assert.match(html, /<h2[^>]*>Earlier in this recruitment<\/h2>/);
  assert.match(html, /href="\/exam-updates\/ibps-spl-xvi-mains-admit-recent"/);
  assert.match(html, /Previous admit card/);
  assert.match(html, /28 Nov 2026/);
  assert.doesNotMatch(html, /ibps-spl-xvi-mains-admit-older/);
});

test('Result page omits earlier admit cards with different stage, mismatched post scope, or equal timestamp', () => {
  const baseResult = {
    id: 'res-mains-2',
    slug: 'ibps-spl-xvi-mains-result-2',
    recruitmentId: 'rec-spl-xvi',
    kind: 'RESULT' as const,
    scope: 'RECRUITMENT_WIDE' as const,
    stage: 'MAINS',
    officialPublishedAt: '2026-12-08T00:00:00.000Z',
    recruitment: {
      id: 'rec-spl-xvi',
      title: 'IBPS SPL-XVI',
      cycleLabel: '2026',
    },
  };

  const makeAdmit = (overrides: Record<string, unknown>) => ({
    id: 'admit-x',
    slug: 'admit-x',
    kind: 'ADMIT_CARD' as const,
    scope: 'RECRUITMENT_WIDE' as const,
    stage: 'MAINS',
    title: 'IBPS Admit Card',
    summary: 'Admit card.',
    officialNoticeUrl: 'https://ibps.in/admit-x',
    officialPublishedAt: '2026-11-28T00:00:00.000Z',
    verifiedAt: '2026-11-28T01:00:00.000Z',
    status: 'PUBLISHED' as const,
    publishedAt: '2026-11-28T02:00:00.000Z',
    recruitment: {
      id: 'rec-spl-xvi',
      title: 'IBPS SPL-XVI',
      cycleLabel: '2026',
    },
    ...overrides,
  });

  // Different stage (PRELIMS vs MAINS)
  const diffStageHtml = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        ...baseResult,
        relatedUpdates: [makeAdmit({ id: 'a1', slug: 'a1', stage: 'PRELIMS' })],
      }),
    }),
  );
  assert.doesNotMatch(diffStageHtml, /Earlier in this recruitment/);

  // Post-scoped admit card on recruitment-wide result
  const postScopedHtml = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        ...baseResult,
        relatedUpdates: [
          makeAdmit({ id: 'a2', slug: 'a2', scope: 'POST_SCOPED' }),
        ],
      }),
    }),
  );
  assert.doesNotMatch(postScopedHtml, /Earlier in this recruitment/);

  // Equal officialPublishedAt timestamp
  const equalTsHtml = renderToStaticMarkup(
    createElement(ExamUpdateDetailView, {
      update: makeDetail({
        ...baseResult,
        relatedUpdates: [
          makeAdmit({
            id: 'a3',
            slug: 'a3',
            officialPublishedAt: '2026-12-08T00:00:00.000Z',
          }),
        ],
      }),
    }),
  );
  assert.doesNotMatch(equalTsHtml, /Earlier in this recruitment/);
});

test('Exam update metadata appends cycle year only for updates within the last 7 days when title lacks a year', () => {
  const recentDate = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const oldDate = new Date(Date.now() - 15 * 86_400_000).toISOString();

  const recentMeta = examUpdateDetailMetadata(
    makeDetail({
      title: 'IBPS RRB PO (CRP-RRBs-XV) Prelims Scorecard',
      officialPublishedAt: recentDate,
      recruitment: {
        id: 'rec-1',
        identityKey: 'ibps-rrb-po-xv',
        issuerKey: 'ibps',
        title: 'IBPS Common Recruitment Process for RRBs (CRP-RRBs-XV)',
        cycleLabel: 'CRP-RRBs-XV (2026)',
        advertisementNumber: null,
        officialNotificationUrl: null,
      },
    }),
  );
  assert.equal(
    recentMeta.title,
    'IBPS RRB PO (CRP-RRBs-XV) Prelims Scorecard (2026)',
  );

  const oldMeta = examUpdateDetailMetadata(
    makeDetail({
      title: 'IBPS RRB PO (CRP-RRBs-XV) Prelims Scorecard',
      officialPublishedAt: oldDate,
      publishedAt: oldDate,
      recruitment: {
        id: 'rec-1',
        identityKey: 'ibps-rrb-po-xv',
        issuerKey: 'ibps',
        title: 'IBPS Common Recruitment Process for RRBs (CRP-RRBs-XV)',
        cycleLabel: 'CRP-RRBs-XV (2026)',
        advertisementNumber: null,
        officialNotificationUrl: null,
      },
    }),
  );
  assert.equal(oldMeta.title, 'IBPS RRB PO (CRP-RRBs-XV) Prelims Scorecard');
});

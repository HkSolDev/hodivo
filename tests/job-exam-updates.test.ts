import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import { tsImport } from 'tsx/esm/api';
import type { ExamUpdateSummary } from '../components/exam-updates/exam-updates-data';
import type { PublicJobItem } from '../components/jobs/job-card';

const {
  JobDetailContent,
}: typeof import('../components/jobs/job-detail-content') = await tsImport(
  '../components/jobs/job-detail-content.tsx',
  {
    parentURL: import.meta.url,
    tsconfig: 'tsconfig.next.json',
  },
);

function makeJob(): PublicJobItem {
  return {
    id: 'job-1',
    slug: 'kvs-pgt-2025',
    postName: 'KVS PGT',
    organization: 'Kendriya Vidyalaya Sangathan',
    category: 'Teaching',
    locations: ['All India'],
    employmentType: 'PERMANENT',
    pay: 'Level 8',
    totalVacancies: 500,
    applicationLastDate: '2026-12-31',
    officialPostedDate: '2026-10-01',
    sourceUrl: 'https://kvsangathan.nic.in',
    officialApplyUrl: 'https://kvsangathan.nic.in/apply',
    sourcePdfUrl: 'https://kvsangathan.nic.in/notice.pdf',
    summary: 'KVS PGT recruitment.',
    details: {},
  };
}

function makeUpdate(
  overrides: Partial<ExamUpdateSummary> = {},
): ExamUpdateSummary {
  return {
    id: 'upd-1',
    slug: 'kvs-select-panel-2025',
    kind: 'RESULT',
    scope: 'RECRUITMENT_WIDE',
    stage: 'FINAL_RESULT',
    title: 'KVS PGT Select Panel 2025',
    summary: 'Final select panel.',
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
    ...overrides,
  };
}

test('Job detail linked exam updates reuse readable stage, official date precedence, and Added to Hodivo fallback', () => {
  const html = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: makeJob(),
      examUpdates: [
        makeUpdate(),
        makeUpdate({
          id: 'upd-2',
          slug: 'kvs-tier1-admit-card',
          kind: 'ADMIT_CARD',
          stage: null,
          title: 'KVS Tier 1 Admit Card',
          officialPublishedAt: null,
          publishedAt: '2026-11-18T00:00:00.000Z',
        }),
      ],
    }),
  );

  assert.match(html, /KVS PGT Select Panel 2025/);
  assert.match(html, /Result · Final result · 14 Nov 2026/);
  assert.doesNotMatch(html, /FINAL_RESULT/);
  assert.match(html, /KVS Tier 1 Admit Card/);
  assert.match(html, /Admit card · Added to Hodivo · 18 Nov 2026/);
});

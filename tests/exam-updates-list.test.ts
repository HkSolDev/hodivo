import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import { tsImport } from 'tsx/esm/api';
import type { ExamUpdateSummary } from '../components/exam-updates/exam-updates-data';

const {
  EXAM_UPDATE_TABS,
  ExamUpdatesPreview,
  ExamUpdatesList,
}: typeof import('../components/exam-updates/exam-updates-list') =
  await tsImport('../components/exam-updates/exam-updates-list.tsx', {
    parentURL: import.meta.url,
    tsconfig: 'tsconfig.next.json',
  });

function makeUpdate(
  overrides: Partial<ExamUpdateSummary> = {},
): ExamUpdateSummary {
  return {
    id: 'u1',
    slug: 'kvs-select-panel-2025',
    kind: 'RESULT',
    scope: 'RECRUITMENT_WIDE',
    stage: 'FINAL_RESULT',
    title: 'KVS PGT Select Panel 2025 — Eastern Region',
    summary: 'Official select panel released.',
    officialNoticeUrl: 'https://kvsangathan.nic.in/select-panel.pdf',
    officialPublishedAt: '2026-11-14T00:00:00.000Z',
    verifiedAt: '2026-11-14T12:00:00.000Z',
    status: 'PUBLISHED',
    publishedAt: '2026-11-16T00:00:00.000Z',
    recruitment: {
      title: 'KVS Recruitment',
      cycleLabel: '2025',
      advertisementNumber: 'KVS/2025',
    },
    ...overrides,
  };
}

const resultsTab = EXAM_UPDATE_TABS[0];
const admitCardsTab = EXAM_UPDATE_TABS[1];

test('homepage admits match live SSC and IBPS recruitment identifiers', (t) => {
  const previous = process.env.AFFILIATE_ENABLED;
  process.env.AFFILIATE_ENABLED = 'true';
  t.after(() => {
    if (previous === undefined) delete process.env.AFFILIATE_ENABLED;
    else process.env.AFFILIATE_ENABLED = previous;
  });

  for (const [identityKey, stage, product] of [
    ['ssc-chsl-2026', 'TIER_I', /examatlas\.com\/test-series\/ssc-chsl-tier-1/],
    [
      'ibps-crp-rrbs-xv-office-assistant',
      'PRELIMS',
      /examatlas\.com\/test-series\/ibps-rrb-office-assistant-prelims/,
    ],
  ] as const) {
    const items = Array.from({ length: 8 }, (_, index) =>
      makeUpdate({
        id: String(index),
        slug: `example-admit-${index}`,
        kind: 'ADMIT_CARD',
        stage,
        recruitment: {
          identityKey: index === 0 ? identityKey : 'example:other:2026',
          title: 'Example exam',
          cycleLabel: '2026',
        },
      }),
    );
    const html = renderToStaticMarkup(
      createElement(ExamUpdatesPreview, { tab: admitCardsTab, items }),
    );
    const slot = html.indexOf('data-study-resource=');
    assert.ok(
      html.indexOf('href="/exam-updates/example-admit-6"') < slot &&
        slot < html.indexOf('href="/exam-updates/example-admit-7"'),
      identityKey,
    );
    assert.match(html, product);
  }
});

test('resolveVerifiedExamKey strips month suffixes like cbse-ctet-december-2026 -> cbse-ctet', async () => {
  const {
    resolveVerifiedExamKey,
  }: typeof import('../components/exam-updates/exam-updates-next-links') =
    await tsImport('../components/exam-updates/exam-updates-next-links.ts', {
      parentURL: import.meta.url,
      tsconfig: 'tsconfig.next.json',
    });
  assert.equal(
    resolveVerifiedExamKey({
      recruitment: { identityKey: 'cbse-ctet-december-2026', title: 'CTET' },
    }),
    'cbse-ctet',
  );
  assert.equal(
    resolveVerifiedExamKey({
      recruitment: { identityKey: 'bseb-bihar-stet-2026', title: 'Bihar STET' },
    }),
    'bseb-bihar-stet',
  );
});

test('Home update previews expose the detail and matching listing links', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdatesPreview, {
      tab: admitCardsTab,
      items: [makeUpdate({ kind: 'CITY_DETAILS', slug: 'example-city-slip' })],
    }),
  );
  assert.match(html, /<h2[^>]*>Admit Cards<\/h2>/);
  assert.match(html, /href="\/exam-updates\?tab=admit-cards"/);
  assert.match(html, /href="\/exam-updates\/example-city-slip"/);
  assert.match(html, /City details/);
  assert.match(
    html,
    /<div class="meta"><span class="details">Final result<\/span><span class="date">14 Nov 2026<\/span><\/div>/,
  );
});

test('Results tab formats FINAL_RESULT as Final result and prefers officialPublishedAt', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdatesList, {
      activeTab: resultsTab,
      q: '',
      items: [makeUpdate()],
      unavailable: false,
    }),
  );

  assert.match(html, /KVS PGT Select Panel 2025 — Eastern Region/);
  assert.match(html, /Final result/);
  assert.doesNotMatch(html, /FINAL_RESULT/);
  assert.match(html, /14 Nov 2026/);
  assert.doesNotMatch(html, /16 Nov 2026/);
  assert.doesNotMatch(html, /Added to Hodivo/);
});

test('Results tab falls back to publishedAt with Added to Hodivo label and omits missing dates', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdatesList, {
      activeTab: resultsTab,
      q: '',
      items: [
        makeUpdate({
          id: 'u-fallback',
          slug: 'bsf-phase-iii-shortlist',
          stage: 'CBT result',
          title: 'BSF Head Constable Phase III Shortlist 2025',
          officialPublishedAt: null,
          publishedAt: '2026-11-18T00:00:00.000Z',
        }),
        makeUpdate({
          id: 'u-no-date',
          slug: 'dsssb-post-code-06-24',
          stage: null,
          title: 'DSSSB Reserve List (Post Code 06/24)',
          officialPublishedAt: null,
          publishedAt: null,
        }),
      ],
      unavailable: false,
    }),
  );

  assert.match(html, /BSF Head Constable Phase III Shortlist 2025/);
  assert.match(html, /CBT result/);
  assert.match(html, /Added to Hodivo/);
  assert.match(html, /18 Nov 2026/);
  assert.match(html, /DSSSB Reserve List \(Post Code 06\/24\)/);
  assert.doesNotMatch(html, /Not specified/);
});

test('Results tab removes repeated Result badge and wraps each row in a single link', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdatesList, {
      activeTab: resultsTab,
      q: '',
      items: [makeUpdate()],
      unavailable: false,
    }),
  );

  assert.doesNotMatch(html, />Result<\/span>/);
  assert.match(
    html,
    /<li[^>]*>\s*<a [^>]*href="\/exam-updates\/kvs-select-panel-2025"[^>]*>[\s\S]*KVS PGT Select Panel 2025 — Eastern Region[\s\S]*Final result[\s\S]*14 Nov 2026[\s\S]*<\/a>\s*<\/li>/,
  );
});

test('Admit Cards tab removes repeated Admit card badge and keeps City details label', () => {
  const html = renderToStaticMarkup(
    createElement(ExamUpdatesList, {
      activeTab: admitCardsTab,
      q: '',
      items: [
        makeUpdate({
          id: 'a1',
          slug: 'ssc-admit-card',
          kind: 'ADMIT_CARD',
          stage: 'WRITTEN_EXAM',
          title: 'SSC CGL Tier 1 Admit Card',
        }),
        makeUpdate({
          id: 'c1',
          slug: 'ssc-city-details',
          kind: 'CITY_DETAILS',
          stage: 'PAPER_2',
          title: 'SSC CGL Tier 1 Exam City Intimation',
        }),
      ],
      unavailable: false,
    }),
  );

  assert.doesNotMatch(html, />Admit card<\/span>/);
  assert.match(html, />City details<\/span>/);
  assert.match(html, /Written exam/);
  assert.match(html, /Paper 2/);
  assert.doesNotMatch(html, /WRITTEN_EXAM/);
  assert.doesNotMatch(html, /PAPER_2/);
});

test('homepage and listing exam cards ignore unapproved issuer logos', () => {
  for (const kind of ['RESULT', 'ADMIT_CARD'] as const) {
    const tab = kind === 'RESULT' ? resultsTab : admitCardsTab;
    const render = (issuerLogoPath?: string) => {
      const items = [{ ...makeUpdate({ kind }), issuerLogoPath }];
      return [
        renderToStaticMarkup(createElement(ExamUpdatesPreview, { tab, items })),
        renderToStaticMarkup(
          createElement(ExamUpdatesList, {
            activeTab: tab,
            q: '',
            items,
            unavailable: false,
          }),
        ),
      ];
    };

    for (const html of [
      ...render(),
      ...render('/job-logos/example.png'),
      ...render('https://example.com/logo.png'),
    ]) {
      assert.doesNotMatch(html, /<img/);
    }
  }
});

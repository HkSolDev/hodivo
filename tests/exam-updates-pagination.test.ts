import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feedPosition, advanceFeedState } from '../components/feed-pagination';
import Fastify from 'fastify';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExamUpdateFeedRow } from '../components/exam-updates/exam-update-card';
import {
  examUpdatesIndexMetadata,
  examUpdatesListingMetadata,
  fetchExamUpdates,
  MAX_EXAM_UPDATES_PAGE,
  planExamUpdatesFeed,
  resolveExamUpdatesPage,
  type ExamUpdateSummary,
} from '../components/exam-updates/exam-updates-data';
import {
  EXAM_UPDATE_TABS,
  ExamUpdatesList,
  examUpdatesTabHref,
  parseExamUpdatesPage,
} from '../components/exam-updates/exam-updates-list';
import { ExamUpdatesPaginationNav } from '../components/exam-updates/exam-updates-pagination-nav';
import type { AffiliateRecommendationItem } from '../components/papers/papers-data';
import nextConfig from '../next.config.js';
import { examUpdateRedirects } from '../src/lib/exam-update-redirects.js';
import { listPublicExamUpdates } from '../src/lib/exam-updates-public.js';
import { registerExamUpdatesRoutes } from '../src/routes/exam-updates.js';

function sampleUpdate(id: string): ExamUpdateSummary & { details: null } {
  return {
    id,
    slug: `ssc-cgl-result-${id}`,
    kind: 'RESULT',
    scope: 'RECRUITMENT_WIDE',
    stage: 'TIER_1',
    title: `SSC CGL Result ${id}`,
    seoTitle: null,
    summary: 'Result published on official portal.',
    officialNoticeUrl: 'https://ssc.gov.in/notice',
    officialPublishedAt: '2026-01-15T00:00:00.000Z',
    verifiedAt: '2026-01-15T01:00:00.000Z',
    status: 'PUBLISHED',
    publishedAt: '2026-01-15T01:00:00.000Z',
    recruitment: {
      title: 'SSC CGL 2026',
      cycleLabel: '2026',
    },
    details: null,
  };
}

function sampleOffer(id: string): AffiliateRecommendationItem {
  return {
    mode: 'CURATED',
    primary: {
      id,
      provider: 'Testbook',
      providerKey: 'testbook',
      resourceType: 'TEST_SERIES',
      title: `Study resource ${id}`,
      url: `https://example.com/${id}`,
      isSearchFallback: false,
    },
    contextualSearch: null,
  };
}

test('only the twelve approved exam notice aliases redirect directly and permanently', async () => {
  const redirects = ((await nextConfig.redirects?.()) ?? []).filter(
    ({ source }) => source.startsWith('/exam-updates/'),
  );
  assert.equal(redirects.length, 12);
  for (const [alias, keep] of Object.entries(examUpdateRedirects)) {
    const source = `/exam-updates/${alias}`;
    const rule = redirects.find((redirect) => redirect.source === source);
    assert.equal(rule?.permanent, true);
    assert.equal(rule?.destination, `/exam-updates/${keep}`);
    assert.ok(!Object.hasOwn(examUpdateRedirects, keep));
  }
  assert.equal(
    examUpdateRedirects[
      'hssc-haryana-police-constable-pst-admit-card-2026-advt-01-2026'
    ],
    'hssc-police-constable-01-2026-pst-admit-card',
  );
});

test('listPublicExamUpdates paginates with skip/take and totalPages when page is given', async () => {
  let capturedFindArgs: Record<string, unknown> | undefined;
  let capturedCountWhere: Record<string, unknown> | undefined;
  const fakeDb = {
    recruitmentUpdate: {
      findMany: async (args: Record<string, unknown>) => {
        capturedFindArgs = args;
        return [sampleUpdate('u21'), sampleUpdate('u22')];
      },
      count: async ({ where }: { where: Record<string, unknown> }) => {
        capturedCountWhere = where;
        return 45;
      },
    },
  } as unknown as Parameters<typeof listPublicExamUpdates>[1];

  const result = await listPublicExamUpdates(
    { kinds: ['RESULT'], page: 2, limit: 20, includeArchived: true },
    fakeDb,
  );

  assert.equal(capturedFindArgs?.skip, 20);
  assert.equal(capturedFindArgs?.take, 21);
  assert.deepEqual(capturedFindArgs?.where, capturedCountWhere);
  assert.deepEqual(capturedCountWhere, {
    status: 'PUBLISHED',
    slug: { notIn: Object.keys(examUpdateRedirects) },
    kind: { in: ['RESULT'] },
  });
  assert.deepEqual(result.pagination, {
    page: 2,
    pageSize: 20,
    totalItems: 45,
    totalPages: 3,
  });
  assert.equal(result.items.length, 2);
});

test('listPublicExamUpdates uses cursor without count when cursor is given for auto-load', async () => {
  let capturedFindArgs: Record<string, unknown> | undefined;
  let countCalled = false;
  const fakeDb = {
    recruitmentUpdate: {
      findMany: async (args: Record<string, unknown>) => {
        capturedFindArgs = args;
        return Array.from({ length: 21 }, (_, idx) =>
          sampleUpdate(`u${21 + idx}`),
        );
      },
      count: async () => {
        countCalled = true;
        return 99;
      },
    },
  } as unknown as Parameters<typeof listPublicExamUpdates>[1];

  const result = await listPublicExamUpdates(
    { kinds: ['RESULT'], cursor: 'u20', limit: 20, includeArchived: true },
    fakeDb,
  );

  assert.equal(countCalled, false);
  assert.deepEqual(capturedFindArgs?.cursor, { id: 'u20' });
  assert.equal(capturedFindArgs?.skip, 1);
  assert.equal(capturedFindArgs?.take, 21);
  assert.equal(result.pagination, undefined);
  assert.equal(result.items.length, 20);
  assert.equal(result.nextCursor, 'u40');
});

test('GET /api/exam-updates validates page and rejects cursor+page', async () => {
  const app = Fastify();
  const fakeDb = {
    recruitmentUpdate: {
      findMany: async () => [sampleUpdate('u1')],
      count: async () => 1,
    },
  } as unknown as Parameters<typeof registerExamUpdatesRoutes>[2];

  registerExamUpdatesRoutes(app, {}, fakeDb);

  const ok = await app.inject({
    method: 'GET',
    url: '/api/exam-updates?kind=RESULTS&includeArchived=true&page=1',
  });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(ok.json().pagination, {
    page: 1,
    pageSize: 20,
    totalItems: 1,
    totalPages: 1,
  });

  const zero = await app.inject({
    method: 'GET',
    url: '/api/exam-updates?page=0',
  });
  assert.equal(zero.statusCode, 400);

  const combined = await app.inject({
    method: 'GET',
    url: '/api/exam-updates?page=2&cursor=abc123',
  });
  assert.equal(combined.statusCode, 400);
});

test('fetchExamUpdates degrades safely when an old backend omits pagination', async () => {
  const fakeFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        items: [sampleUpdate('u1')],
        nextCursor: 'u1',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );

  const result = await fetchExamUpdates(
    { kind: 'RESULTS', page: 2, includeArchived: true },
    fakeFetch,
    'https://hodivo.app',
  );

  assert.ok(result);
  assert.equal(result.items.length, 1);
  assert.equal(result.pagination, undefined);
});

test('resolveExamUpdatesPage follows nextCursor when pagination is absent and 404s only on confirmed exhaustion', async () => {
  const seenUrls: string[] = [];
  const legacyFetch: typeof fetch = async (input) => {
    const url = String(input);
    seenUrls.push(url);
    const params = new URL(url).searchParams;
    const cursor = params.get('cursor');
    if (!cursor) {
      return new Response(
        JSON.stringify({
          items: [sampleUpdate('u1'), sampleUpdate('u2')],
          nextCursor: 'u2',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (cursor === 'u2') {
      return new Response(
        JSON.stringify({
          items: [sampleUpdate('u3')],
          nextCursor: null,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ items: [], nextCursor: null }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const page1 = await resolveExamUpdatesPage(
    { kind: 'RESULTS', page: 1 },
    legacyFetch,
    'https://hodivo.app',
  );
  assert.equal(page1.status, 'ok');
  if (page1.status === 'ok') {
    assert.equal(page1.nextCursor, 'u2');
    assert.equal(page1.pagination, undefined);
  }

  const page2 = await resolveExamUpdatesPage(
    { kind: 'RESULTS', page: 2 },
    legacyFetch,
    'https://hodivo.app',
  );
  assert.equal(page2.status, 'ok');
  if (page2.status === 'ok') {
    assert.deepEqual(
      page2.items.map((item) => item.id),
      ['u3'],
    );
    assert.equal(page2.nextCursor, null);
  }
  assert.ok(seenUrls.some((u) => u.includes('cursor=u2')));

  const page3 = await resolveExamUpdatesPage(
    { kind: 'RESULTS', page: 3 },
    legacyFetch,
    'https://hodivo.app',
  );
  assert.deepEqual(page3, { status: 'not_found' });

  const failingCursorFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (!url.includes('cursor=')) {
      return new Response(
        JSON.stringify({ items: [sampleUpdate('u1')], nextCursor: 'u1' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('Service Unavailable', { status: 503 });
  };
  const midWalkFailure = await resolveExamUpdatesPage(
    { kind: 'RESULTS', page: 2 },
    failingCursorFetch,
    'https://hodivo.app',
  );
  assert.deepEqual(midWalkFailure, { status: 'unavailable' });
});

test('examUpdatesIndexMetadata sets self-canonical per page and noindex on searches', () => {
  const resultsPage2 = examUpdatesIndexMetadata('https://hodivo.app', {
    tab: 'results',
    page: 2,
    q: '',
  });
  assert.equal(
    resultsPage2.alternates?.canonical,
    'https://hodivo.app/exam-updates?tab=results&page=2',
  );
  assert.equal(resultsPage2.robots, undefined);

  const admitCardsPage1 = examUpdatesIndexMetadata('https://hodivo.app', {
    tab: 'admit-cards',
    page: 1,
    q: '',
  });
  assert.equal(
    admitCardsPage1.alternates?.canonical,
    'https://hodivo.app/exam-updates?tab=admit-cards',
  );
  assert.equal(admitCardsPage1.robots, undefined);

  const search = examUpdatesIndexMetadata('https://hodivo.app', {
    tab: 'results',
    page: 1,
    q: 'ssc',
  });
  assert.equal(search.alternates?.canonical, 'https://hodivo.app/exam-updates');
  assert.deepEqual(search.robots, { index: false, follow: true });
});

test('examUpdatesListingMetadata sets noindex, follow and base canonical for empty or unavailable listings', () => {
  const unavailablePage999 = examUpdatesListingMetadata('https://hodivo.app', {
    tab: 'results',
    page: 999,
    q: '',
    listing: { status: 'unavailable' },
  });
  assert.deepEqual(unavailablePage999.robots, { index: false, follow: true });
  assert.equal(
    unavailablePage999.alternates?.canonical,
    'https://hodivo.app/exam-updates',
  );

  const emptyFirstTab = examUpdatesListingMetadata('https://hodivo.app', {
    tab: 'admit-cards',
    page: 1,
    q: '',
    listing: { status: 'ok', items: [], nextCursor: null },
  });
  assert.deepEqual(emptyFirstTab.robots, { index: false, follow: true });
  assert.equal(
    emptyFirstTab.alternates?.canonical,
    'https://hodivo.app/exam-updates?tab=admit-cards',
  );

  const validPage2 = examUpdatesListingMetadata('https://hodivo.app', {
    tab: 'results',
    page: 2,
    q: '',
    listing: { status: 'ok', items: [sampleUpdate('u21')], nextCursor: null },
  });
  assert.equal(validPage2.robots, undefined);
  assert.equal(
    validPage2.alternates?.canonical,
    'https://hodivo.app/exam-updates?tab=results&page=2',
  );
});

test('ExamUpdatesList keeps SSR Next link for crawlers even without pagination, and load state advances and hides Next at end', () => {
  const page1Html = renderToStaticMarkup(
    createElement(ExamUpdatesList, {
      activeTab: EXAM_UPDATE_TABS[0],
      q: '',
      page: 1,
      nextCursor: 'u20',
      items: [sampleUpdate('u1'), sampleUpdate('u2')],
      unavailable: false,
    }),
  );
  assert.match(
    page1Html,
    /rel="next"[^>]*href="\/exam-updates\?tab=results&amp;page=2"/,
  );

  const lastHtml = renderToStaticMarkup(
    createElement(ExamUpdatesList, {
      activeTab: EXAM_UPDATE_TABS[0],
      q: '',
      page: MAX_EXAM_UPDATES_PAGE,
      totalPages: MAX_EXAM_UPDATES_PAGE + 1,
      nextCursor: 'u20',
      items: [sampleUpdate('u1')],
      unavailable: false,
    }),
  );
  assert.doesNotMatch(lastHtml, /rel="next"/);

  const initial = feedPosition(1, 'u20', 3);
  assert.deepEqual(initial, {
    loadedPage: 1,
    nextCursor: 'u20',
    nextPageTarget: 2,
  });

  assert.equal(advanceFeedState(initial, 1, 'u20').nextCursor, null);
  // An overview can scroll past overlaps. The exam listing ends at a duplicate-only batch.
  assert.equal(advanceFeedState(initial, 0, 'u40').nextCursor, 'u40');
  assert.equal(
    advanceFeedState(initial, 0, 'u40', { stopOnEmpty: true }).nextCursor,
    null,
  );
  assert.equal(
    advanceFeedState(initial, 1, 'u40', { totalPages: 2 }).nextCursor,
    null,
  );
  assert.equal(
    advanceFeedState({ loadedPage: 1, nextCursor: 2 }, 0, 3).nextCursor,
    3,
  );
  const afterPage2 = advanceFeedState(initial, 20, 'u40');
  assert.deepEqual(afterPage2, {
    loadedPage: 2,
    nextCursor: 'u40',
    nextPageTarget: 3,
  });
  const navAfterPage2 = renderToStaticMarkup(
    createElement(ExamUpdatesPaginationNav, {
      tabValue: 'results',
      q: '',
      previousPage: null,
      nextPage: afterPage2.nextPageTarget,
    }),
  );
  assert.match(navAfterPage2, /href="\/exam-updates\?tab=results&amp;page=3"/);

  const afterEnd = advanceFeedState(afterPage2, 5, null);
  assert.deepEqual(afterEnd, {
    loadedPage: 3,
    nextCursor: null,
    nextPageTarget: null,
  });
  const navAtEndFromPage1 = renderToStaticMarkup(
    createElement(ExamUpdatesPaginationNav, {
      tabValue: 'results',
      q: '',
      previousPage: null,
      nextPage: afterEnd.nextPageTarget,
    }),
  );
  assert.equal(navAtEndFromPage1, '');

  const navAtEndFromPage2 = renderToStaticMarkup(
    createElement(ExamUpdatesPaginationNav, {
      tabValue: 'results',
      q: '',
      previousPage: 1,
      nextPage: null,
    }),
  );
  assert.match(navAtEndFromPage2, /rel="prev"/);
  assert.doesNotMatch(navAtEndFromPage2, /rel="next"/);
});

test('planExamUpdatesFeed schedules recommendation slots across appended rows and ads repeat past the first batch', () => {
  const items = Array.from({ length: 40 }, (_, index) => ({
    id: `u${index + 1}`,
    studyResource: sampleOffer(`offer-${index + 1}`),
  }));
  const trending = Array.from({ length: 6 }, (_, index) =>
    sampleOffer(`trending-${index + 1}`),
  );

  const { studyResources, adPlan } = planExamUpdatesFeed(
    items,
    trending,
    'result',
  );

  assert.deepEqual([...adPlan.adIndices], [3, 8, 12, 17, 21, 26, 30, 35, 39]);
  assert.ok(studyResources.has(6));
  assert.ok(studyResources.has(13));
  assert.ok(studyResources.has(20));
  assert.ok(studyResources.has(27));
  assert.ok(studyResources.has(34));

  const appendedRowHtml = renderToStaticMarkup(
    createElement(ExamUpdateFeedRow, {
      update: sampleUpdate('u21'),
      pageType: 'result',
      adSlotId: '2033003366',
      recommendation: studyResources.get(20),
      showAd: adPlan.adIndices.has(20),
      houseAd: adPlan.houseAdIndices.has(20),
    }),
  );
  assert.match(appendedRowHtml, /data-study-resource/);
  assert.match(appendedRowHtml, /Study resource /);
  assert.doesNotMatch(appendedRowHtml, /data-ad-placement/);
});

test('parseExamUpdatesPage and examUpdatesTabHref handle valid and invalid pages', () => {
  assert.equal(parseExamUpdatesPage(undefined), 1);
  assert.equal(parseExamUpdatesPage('2'), 2);
  assert.equal(parseExamUpdatesPage('0'), null);
  assert.equal(parseExamUpdatesPage('abc'), null);
  assert.equal(parseExamUpdatesPage(['1', '2']), null);

  assert.equal(
    examUpdatesTabHref(EXAM_UPDATE_TABS[0], '', 2),
    '/exam-updates?tab=results&page=2',
  );
  assert.equal(
    examUpdatesTabHref(EXAM_UPDATE_TABS[1], 'rrb', 3),
    '/exam-updates?tab=admit-cards&q=rrb&page=3',
  );
});

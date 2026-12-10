import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AffiliateRecommendationCard } from '../components/recommendations/affiliate-recommendation-card';
import { homeStudyResourceSlots } from '../frontend/home-view';
import type { AffiliateRecommendationItem } from '../components/papers/papers-data';

const homeMock: AffiliateRecommendationItem = {
  mode: 'CURATED',
  primary: {
    id: 'example-home-mock',
    provider: 'ExamAtlas',
    providerKey: 'examatlas',
    title: 'Example Tier 1 Mock',
    resourceType: 'MOCK_TEST',
    url: 'https://examatlas.com/test-series/example?ref=HODIVO',
    isSearchFallback: false,
  },
  contextualSearch: null,
};

test('homepage resource row keeps affiliate tags, sponsored rel, and commission disclosure', () => {
  const html = renderToStaticMarkup(
    React.createElement(AffiliateRecommendationCard, {
      pagePath: '/',
      pageType: 'admit-card',
      feed: true,
      recommendation: homeMock,
    }),
  );
  assert.match(html, /Study resource/);
  assert.match(html, /Example Tier 1 Mock/);
  assert.match(html, /Try on ExamAtlas/);
  assert.match(
    html,
    /href="https:\/\/examatlas\.com\/test-series\/example\?ref=HODIVO"/,
  );
  assert.match(html, /rel="noopener noreferrer sponsored"/);
  assert.match(html, /Affiliate link/);
  const amazon = renderToStaticMarkup(
    React.createElement(AffiliateRecommendationCard, {
      pagePath: '/',
      pageType: 'job',
      feed: true,
      recommendation: {
        ...homeMock,
        primary: {
          ...homeMock.primary,
          provider: 'Amazon',
          providerKey: 'amazon',
          url: 'https://www.amazon.in/s?k=UPSC+CDS&tag=hodivo-21',
          isSearchFallback: true,
        },
      },
    }),
  );
  assert.match(
    amazon,
    /href="https:\/\/www\.amazon\.in\/s\?k=UPSC\+CDS&amp;tag=hodivo-21"/,
  );
  assert.match(amazon, /As an Amazon Associate/);
});

test('homepage picks each seventh slot in top-rank order and prefers slice matches', () => {
  const ranked1: AffiliateRecommendationItem = {
    ...homeMock,
    primary: { ...homeMock.primary, id: 'ranked-1' },
  };
  const ranked2: AffiliateRecommendationItem = {
    ...homeMock,
    primary: { ...homeMock.primary, id: 'ranked-2', provider: 'Amazon' },
  };
  const ranked3: AffiliateRecommendationItem = {
    ...homeMock,
    primary: { ...homeMock.primary, id: 'ranked-3' },
  };
  const sliceMatch: AffiliateRecommendationItem = {
    ...homeMock,
    primary: { ...homeMock.primary, id: 'slice-match' },
  };
  const items = Array.from({ length: 21 }, (_, index) => ({
    id: String(index),
    studyResource: index === 9 ? sliceMatch : null,
  }));
  const slots = homeStudyResourceSlots(items, [ranked1, ranked2, ranked3]);
  assert.deepEqual([...slots.keys()], [6, 13, 20]);
  assert.equal(slots.get(6)?.primary.id, 'ranked-1');
  assert.equal(slots.get(13)?.primary.id, 'slice-match');
  assert.equal(slots.get(20)?.primary.id, 'ranked-2');
  assert.equal(
    homeStudyResourceSlots(items.slice(0, 10), [ranked1, ranked2]).get(6)
      ?.primary.id,
    'ranked-1',
  );
});

test('homepage counts each seven organic rows across loads and skips unmatched or repeated offers', () => {
  const other = {
    ...homeMock,
    primary: { ...homeMock.primary, id: 'example-second' },
  };
  const items = Array.from({ length: 21 }, (_, index) => ({
    id: String(index),
    studyResource:
      index === 1 || index === 17 ? homeMock : index === 11 ? other : null,
  }));
  assert.deepEqual([...homeStudyResourceSlots(items.slice(0, 6)).keys()], []);
  assert.deepEqual([...homeStudyResourceSlots(items.slice(0, 10)).keys()], [6]);
  assert.deepEqual([...homeStudyResourceSlots(items).keys()], [6, 13]);
});

test('homepage fills each seventh slot from trending offers even when notices have no match', () => {
  const items = Array.from({ length: 21 }, (_, index) => ({
    id: String(index),
  }));
  const book: AffiliateRecommendationItem = {
    ...homeMock,
    primary: {
      ...homeMock.primary,
      id: 'example-trending-book',
      provider: 'Amazon',
    },
  };
  const trending = [homeMock, book];
  const slots = homeStudyResourceSlots(items, trending);
  assert.deepEqual([...slots.keys()], [6, 13, 20]);
  assert.notEqual(slots.get(6)?.primary.id, slots.get(13)?.primary.id);
  assert.deepEqual(
    homeStudyResourceSlots(items.slice(0, 10), trending).get(6),
    slots.get(6),
  );
});

test('AffiliateRecommendationCard renders CURATED mode with disclosure and sponsored rel', () => {
  const html = renderToStaticMarkup(
    React.createElement(AffiliateRecommendationCard, {
      pagePath: '/papers/ibps-rrb-clerk/2024-prelims',
      pageType: 'paper',
      recommendation: {
        mode: 'CURATED',
        primary: {
          id: 'ibps-rrb-clerk-examatlas-mock',
          provider: 'ExamAtlas',
          providerKey: 'examatlas',
          title: 'IBPS RRB Clerk Full-Length Mock Test Series',
          url: 'https://www.examatlas.in/ibps-rrb-clerk?ref=hodivo',
          isSearchFallback: false,
        },
        contextualSearch: null,
      },
    }),
  );

  assert.match(html, /data-affiliate-mode="CURATED"/);
  assert.match(html, /Recommended study resources/);
  assert.match(html, /Test Series/);
  assert.match(html, /ExamAtlas/);
  assert.match(
    html,
    /href="https:\/\/www\.examatlas\.in\/ibps-rrb-clerk\?ref=hodivo"/,
  );
  assert.match(html, /rel="noopener noreferrer sponsored"/);
  assert.doesNotMatch(html, /Explore more/);
});

test('AffiliateRecommendationCard renders AUTO mode with Amazon search link', () => {
  const html = renderToStaticMarkup(
    React.createElement(AffiliateRecommendationCard, {
      pagePath: '/jobs/up-police-si-2026',
      pageType: 'job',
      recommendation: {
        mode: 'AUTO',
        primary: {
          id: 'auto-amazon-up-police-si',
          provider: 'Amazon',
          providerKey: 'amazon',
          title: 'UP Police SI Books & Previous Year Papers',
          url: 'https://www.amazon.in/s?k=UP%20Police%20SI&tag=hodivo-21',
          isSearchFallback: true,
        },
        contextualSearch: null,
      },
    }),
  );

  assert.match(html, /data-affiliate-mode="AUTO"/);
  assert.match(html, /Browse on Amazon/);
  assert.match(
    html,
    /href="https:\/\/www\.amazon\.in\/s\?k=UP%20Police%20SI&amp;tag=hodivo-21"/,
  );
});

test('AffiliateRecommendationCard renders MIXED mode with 1 curated offer + 1 compact explore link', () => {
  const html = renderToStaticMarkup(
    React.createElement(AffiliateRecommendationCard, {
      pagePath: '/papers/ssc-je/2025-ssc-je-civil-paper-1',
      pageType: 'paper',
      recommendation: {
        mode: 'MIXED',
        primary: {
          id: 'ssc-je-civil-amazon-pyq',
          provider: 'Amazon',
          providerKey: 'amazon',
          title:
            'SSC JE Civil Engineering Previous Year Solved Papers (PYQ Book)',
          url: 'https://www.amazon.in/dp/B09XYZ1234?tag=hodivo-21',
          isSearchFallback: false,
        },
        contextualSearch: {
          id: 'auto-amazon-ssc-je',
          provider: 'Amazon',
          providerKey: 'amazon',
          title: 'SSC JE Civil Books & Previous Year Papers',
          url: 'https://www.amazon.in/s?k=SSC%20JE%20Civil&tag=hodivo-21',
          isSearchFallback: true,
        },
      },
    }),
  );

  assert.match(html, /data-affiliate-mode="MIXED"/);
  assert.match(
    html,
    /href="https:\/\/www\.amazon\.in\/dp\/B09XYZ1234\?tag=hodivo-21"/,
  );
  assert.match(html, /Books &amp; ebooks/);
  assert.equal((html.match(/<aside\b/g) ?? []).length, 1);
});

test('AffiliateRecommendationCard renders nothing when recommendation is null or undefined', () => {
  assert.equal(
    renderToStaticMarkup(
      React.createElement(AffiliateRecommendationCard, {
        pagePath: '/papers/ssc-je/2025-ssc-je-civil-paper-1',
        pageType: 'paper',
        recommendation: null,
      }),
    ),
    '',
  );
});

test('homepage jobs show one community card in the first insert slot', async (context) => {
  Object.defineProperty(globalThis, 'React', {
    value: React,
    configurable: true,
  });
  context.after(() => {
    Reflect.deleteProperty(globalThis, 'React');
  });
  const { JobOverviewFeed } =
    await import('../components/jobs/home-overview-feed');
  const items = Array.from({ length: 21 }, (_, index) => ({
    id: String(index),
    postName: `Example job ${index + 1}`,
  })) as React.ComponentProps<typeof JobOverviewFeed>['items'];
  const html = renderToStaticMarkup(
    React.createElement(JobOverviewFeed, {
      items,
      nextCursor: null,
      loadPage: async () => null,
      labelledBy: 'jobs-title',
      trendingResources: [homeMock],
    }),
  );

  assert.equal((html.match(/data-community-prompt="/g) ?? []).length, 1);
  assert.match(
    html,
    /Example job 3[\s\S]*data-community-prompt="[\s\S]*Example job 4/,
  );
  assert.match(html, /Example job 7[\s\S]*Study resource[\s\S]*Example job 8/);
});

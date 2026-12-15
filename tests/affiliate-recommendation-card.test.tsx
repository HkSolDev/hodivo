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
  assert.match(html, /View mock tests ↗/);
  assert.doesNotMatch(html, />ExamAtlas</);
  assert.match(
    html,
    /href="https:\/\/examatlas\.com\/test-series\/example\?ref=HODIVO"/,
  );
  assert.match(html, /rel="noopener noreferrer sponsored"/);
  assert.match(html, /View mock tests ↗/);
  assert.doesNotMatch(html, />ExamAtlas</);
  assert.doesNotMatch(html, /earn a commission/i);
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
  assert.match(amazon, /Solved papers &amp; latest exam guide/);
  assert.doesNotMatch(amazon, /earns from qualifying purchases/i);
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
  assert.match(html, /Check previous year papers/);
  assert.match(html, /Previous year papers/);
  assert.doesNotMatch(html, /Books &amp; ebooks/);
  assert.doesNotMatch(html, /Recommended study resource on/i);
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
  assert.match(html, /Previous year papers/);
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

test('homepage columns deduplicate trending fallbacks via excludeIds', () => {
  const book1: AffiliateRecommendationItem = {
    ...homeMock,
    primary: {
      ...homeMock.primary,
      id: 'auto-amazon-job-1',
      provider: 'Amazon',
      providerKey: 'amazon',
      isSearchFallback: true,
    },
  };
  const book2: AffiliateRecommendationItem = {
    ...homeMock,
    primary: {
      ...homeMock.primary,
      id: 'auto-amazon-job-2',
      provider: 'Amazon',
      providerKey: 'amazon',
      isSearchFallback: true,
    },
  };
  const book3: AffiliateRecommendationItem = {
    ...homeMock,
    primary: {
      ...homeMock.primary,
      id: 'auto-amazon-job-3',
      provider: 'Amazon',
      providerKey: 'amazon',
      isSearchFallback: true,
    },
  };
  const items = Array.from({ length: 10 }, (_, index) => ({
    id: String(index),
  }));
  const trending = [book1, book2, book3];

  const jobsSlots = homeStudyResourceSlots(items, trending);
  const usedAfterJobs = [...jobsSlots.values()].map((r) => r.primary.id);
  const resultsSlots = homeStudyResourceSlots(items, trending, {
    excludeIds: usedAfterJobs,
  });
  const usedAfterResults = [
    ...usedAfterJobs,
    ...[...resultsSlots.values()].map((r) => r.primary.id),
  ];
  const admitSlots = homeStudyResourceSlots(items, trending, {
    excludeIds: usedAfterResults,
  });

  assert.equal(jobsSlots.get(6)?.primary.id, 'auto-amazon-job-1');
  assert.equal(resultsSlots.get(6)?.primary.id, 'auto-amazon-job-2');
  assert.equal(admitSlots.get(6)?.primary.id, 'auto-amazon-job-3');
});

test('AffiliateRecommendationCard hides platform names and uses Browse exam books for Bookchor store links', () => {
  const html = renderToStaticMarkup(
    React.createElement(AffiliateRecommendationCard, {
      pagePath: '/jobs/ssc-je-2026',
      pageType: 'job',
      recommendation: {
        mode: 'CURATED',
        primary: {
          id: 'bookchor-store',
          provider: 'Bookchor',
          providerKey: 'bookchor',
          title: 'Competitive Exam Books & Previous Year Papers',
          url: 'https://inr.li/1dc',
          isSearchFallback: false,
          ctaLabel: 'Browse exam books',
        },
        contextualSearch: null,
      },
    }),
  );
  assert.match(html, /Browse exam books/);
  assert.doesNotMatch(html, />Bookchor</);
  assert.match(html, /href="https:\/\/inr\.li\/1dc"/);
});

test('AffiliateRecommendationCard renders uniform single-button UI for Testbook without promo clutter', () => {
  const rec = {
    mode: 'MIXED' as const,
    primary: {
      id: 'up-police-constable-testbook-series',
      provider: 'Testbook',
      providerKey: 'testbook' as const,
      resourceType: 'TEST_SERIES' as const,
      title: 'UP Police Constable Mock Test Series',
      url: 'https://testbook.com/up-police-constable/test-series',
      ctaLabel: 'View mock tests',
      referralCode: 'QYS6V6',
      isSearchFallback: false,
    },
    contextualSearch: null,
  };

  const detailHtml = renderToStaticMarkup(
    React.createElement(AffiliateRecommendationCard, {
      pagePath: '/jobs/up-police-constable',
      pageType: 'job',
      recommendation: rec,
    }),
  );
  assert.match(
    detailHtml,
    /href="https:\/\/testbook\.com\/up-police-constable\/test-series"/,
  );
  assert.match(detailHtml, /View mock tests/);
  assert.doesNotMatch(detailHtml, /Study resource on Testbook/i);
  assert.doesNotMatch(detailHtml, /Code: QYS6V6/i);

  const feedHtml = renderToStaticMarkup(
    React.createElement(AffiliateRecommendationCard, {
      pagePath: '/',
      pageType: 'job',
      feed: true,
      recommendation: rec,
    }),
  );
  assert.match(
    feedHtml,
    /href="https:\/\/testbook\.com\/up-police-constable\/test-series"/,
  );
  assert.match(feedHtml, /View mock tests/);
  assert.doesNotMatch(feedHtml, /Study resource on Testbook/i);
  assert.doesNotMatch(feedHtml, /Code QYS6V6/i);
});

test('AffiliateRecommendationCard orders detail offers as ExamAtlas > Test Series Pro > Amazon > Testbook > Bookchor without showing provider names', () => {
  const html = renderToStaticMarkup(
    React.createElement(AffiliateRecommendationCard, {
      pagePath: '/jobs/ssc-chsl-2026',
      pageType: 'job',
      recommendation: {
        mode: 'MIXED',
        primary: {
          id: 'ssc-chsl-examatlas',
          provider: 'ExamAtlas',
          providerKey: 'examatlas',
          resourceType: 'TEST_SERIES',
          title: 'SSC CHSL Tier 1 Mock Test Series',
          url: 'https://examatlas.com/test-series/ssc-chsl-tier-1-mock-test-2026?ref=HODIVO',
          isSearchFallback: false,
        },
        secondaryOffers: [
          {
            id: 'ssc-chsl-testbook',
            provider: 'Testbook',
            providerKey: 'testbook',
            resourceType: 'TEST_SERIES',
            title: 'SSC CHSL Mock Test Series',
            url: 'https://testbook.com/invite/QYS6V6',
            isSearchFallback: false,
          },
          {
            id: 'ssc-chsl-testseriespro',
            provider: 'Test Series Pro',
            providerKey: 'testseriespro',
            resourceType: 'TEST_SERIES',
            title: 'SSC Exams Mock Test Package',
            url: 'https://testseriespro.com/product/ssc-exams-mock-test/?ref=hksoldev',
            ctaLabel: 'Test Series Pro mock tests',
            isSearchFallback: false,
          },
        ],
        contextualSearch: {
          id: 'auto-amazon-ssc-chsl',
          provider: 'Amazon',
          providerKey: 'amazon',
          title: 'SSC CHSL Previous Year Solved Papers',
          url: 'https://www.amazon.in/s?k=SSC%20CHSL%20previous%20year%20papers%20book&tag=hodivo-21',
          isSearchFallback: true,
        },
      },
      extraOffers: [
        {
          id: 'bookchor-inrdeals-store',
          provider: 'Bookchor',
          providerKey: 'bookchor',
          resourceType: 'BOOK',
          title: 'Competitive Exam Books',
          url: 'https://inr.li/1dg',
          isSearchFallback: false,
        },
      ],
    }),
  );

  const eaPos = html.indexOf('examatlas.com/test-series/ssc-chsl');
  const tspPos = html.indexOf(
    'testseriespro.com/product/ssc-exams-mock-test/?ref=hksoldev',
  );
  const amzPos = html.indexOf('amazon.in/s?k=SSC%20CHSL');
  const tbPos = html.indexOf('testbook.com/invite/QYS6V6');
  const bcPos = html.indexOf('inr.li/1dg');

  assert.ok(
    eaPos !== -1 &&
      tspPos !== -1 &&
      amzPos !== -1 &&
      tbPos !== -1 &&
      bcPos !== -1,
  );
  assert.ok(
    eaPos < tspPos && tspPos < amzPos && amzPos < tbPos && tbPos < bcPos,
  );
  assert.doesNotMatch(html, /Test Series Pro/i);
  assert.doesNotMatch(html, />ExamAtlas</i);
  assert.doesNotMatch(html, />Testbook</i);
  assert.doesNotMatch(html, />Amazon</i);
  assert.doesNotMatch(html, />Bookchor</i);
});

test('homeStudyResourceSlots and homeTrendingStudyResources rank ExamAtlas > Test Series Pro > Amazon > Testbook > Bookchor', async () => {
  const previous = process.env.AFFILIATE_ENABLED;
  process.env.AFFILIATE_ENABLED = 'true';
  try {
    const items = Array.from({ length: 7 }, (_, index) => {
      if (index === 0) {
        return {
          id: 'bookchor-item',
          studyResource: {
            mode: 'CURATED' as const,
            primary: {
              id: 'bc-1',
              provider: 'Bookchor',
              providerKey: 'bookchor' as const,
              title: 'Competitive Exam Books',
              url: 'https://inr.li/1dg',
              isSearchFallback: false,
            },
            contextualSearch: null,
          },
        };
      }
      if (index === 1) {
        return {
          id: 'tsp-item',
          studyResource: {
            mode: 'CURATED' as const,
            primary: {
              id: 'tsp-1',
              provider: 'Test Series Pro',
              providerKey: 'testseriespro' as const,
              title: 'SSC Exams Mock Test Package',
              url: 'https://testseriespro.com/product/ssc-exams-mock-test/?ref=hksoldev',
              isSearchFallback: false,
            },
            contextualSearch: null,
          },
        };
      }
      return { id: String(index) };
    });

    const slots = homeStudyResourceSlots(items, []);
    assert.equal(slots.get(6)?.primary.id, 'tsp-1');

    const { homeTrendingStudyResources } =
      await import('../components/jobs/home-study-resources');
    const trending = homeTrendingStudyResources(
      [
        { id: '1', examKey: 'rbi-grade-a', postName: 'RBI Grade A' },
        { id: '2', examKey: 'ssc-chsl', postName: 'SSC CHSL Tier 1' },
        {
          id: '3',
          examKey: 'up-police-constable',
          postName: 'UP Police Constable',
        },
      ] as Parameters<typeof homeTrendingStudyResources>[0],
      [],
    );
    const keys = trending.map((r) => r.primary.providerKey);
    assert.ok(keys.includes('examatlas'));
    assert.ok(keys.includes('testseriespro'));
    assert.ok(keys.includes('bookchor'));
    assert.ok(keys.indexOf('examatlas') < keys.indexOf('testseriespro'));
    assert.ok(keys.indexOf('testseriespro') < keys.indexOf('bookchor'));
  } finally {
    if (previous === undefined) delete process.env.AFFILIATE_ENABLED;
    else process.env.AFFILIATE_ENABLED = previous;
  }
});

test('AffiliateRecommendationCard renders preparation book copy for non-PYQ search fallbacks', () => {
  const html = renderToStaticMarkup(
    <AffiliateRecommendationCard
      pagePath="/jobs/rbi-summer-internship"
      pageType="job"
      embedded
      hideHeading
      recommendation={{
        mode: 'AUTO',
        primary: {
          id: 'auto-amazon-prep-rbi-internship',
          provider: 'Amazon',
          providerKey: 'amazon',
          resourceType: 'BOOK',
          title: 'Banking, Finance & Interview Preparation Books',
          url: 'https://www.amazon.in/s?k=RBI%20banking%20economics%20interview%20preparation%20books&tag=hodivo-21',
          isSearchFallback: true,
          ctaLabel: 'Browse preparation books',
        },
        contextualSearch: null,
      }}
    />,
  );

  const visibleText = html.replace(/<[^>]+>/g, ' ');
  assert.match(html, />Preparation books</);
  assert.match(html, /Interview, aptitude &amp; preparation guides/);
  assert.match(html, /Browse preparation books →/);
  assert.doesNotMatch(visibleText, /Previous year papers/);
  assert.doesNotMatch(visibleText, /Amazon|ExamAtlas|Testbook/i);
});

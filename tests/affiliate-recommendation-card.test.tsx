import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AffiliateRecommendationCard } from '../components/recommendations/affiliate-recommendation-card';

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

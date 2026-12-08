import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AMAZON_ASSOCIATES_TAG,
  buildAmazonProductUrl,
  buildAmazonSearchUrl,
  isValidAsin,
  loadStoredAffiliateOffers,
  resolveAffiliateConfig,
  resolveAffiliateRecommendation,
  validateProviderUrl,
  type AffiliateCatalog,
  type AffiliateConfig,
} from '../src/lib/affiliate-recommendations.js';

const ENABLED_CONFIG: AffiliateConfig = {
  enabled: true,
  amazonTag: AMAZON_ASSOCIATES_TAG,
  disabledProviders: new Set(),
  excludedExamKeys: new Set(),
};

const FIXTURE_CATALOG: AffiliateCatalog = {
  excludedExamKeys: ['excluded-exam'],
  offers: [
    {
      id: 'ssc-je-civil-amazon-pyq',
      provider: 'amazon',
      offerTitle:
        'SSC JE Civil Engineering Previous Year Solved Papers (PYQ Book)',
      examKey: 'ssc-je',
      discipline: 'civil',
      subject: null,
      paperSlug: null,
      asin: 'B09XYZ1234',
      trackedUrl: null,
      mode: 'MIXED',
      active: true,
    },
    {
      id: 'ibps-rrb-clerk-examatlas-mock',
      provider: 'examatlas',
      offerTitle: 'IBPS RRB Office Assistant (Clerk) Prelims Mock Test 2026',
      resourceType: 'MOCK_TEST',
      examKey: 'ibps-rrb-clerk',
      tier: 'prelims',
      discipline: null,
      subject: null,
      paperSlug: null,
      asin: null,
      trackedUrl:
        'https://examatlas.com/test-series/ibps-rrb-office-assistant-prelims-mock-test?ref=HODIVO',
      mode: 'MIXED',
      isFree: true,
      active: true,
    },
    {
      id: 'inactive-curated-offer',
      provider: 'amazon',
      offerTitle: 'Inactive SSC CGL Book',
      examKey: 'ssc-cgl',
      discipline: null,
      subject: null,
      paperSlug: null,
      asin: 'B0INACTIVE',
      trackedUrl: null,
      mode: 'CURATED',
      active: false,
      suppressAutoFallback: true,
    },
    {
      id: 'bad-domain-examatlas',
      provider: 'examatlas',
      offerTitle: 'Unsafe Domain Offer',
      examKey: 'upsc-cds',
      discipline: null,
      subject: null,
      paperSlug: null,
      asin: null,
      trackedUrl: 'https://evil.example.com/phish',
      mode: 'CURATED',
      active: true,
    },
  ],
};

test('global feature flag defaults to disabled in production', () => {
  const defaultConfig = resolveAffiliateConfig({});
  assert.equal(defaultConfig.enabled, false);
  assert.equal(defaultConfig.amazonTag, 'hodivo-21');

  const res = resolveAffiliateRecommendation(
    { examKey: 'ssc-je', discipline: 'civil', title: 'SSC JE Civil 2025' },
    FIXTURE_CATALOG,
    defaultConfig,
  );
  assert.equal(res, null);
});

test('ASIN validation and canonical Amazon URL generation use hodivo-21', () => {
  assert.equal(isValidAsin('B09XYZ1234'), true);
  assert.equal(isValidAsin('b09xyz1234'), false);
  assert.equal(isValidAsin('SHORT'), false);
  assert.equal(isValidAsin('B09XYZ123!'), false);

  assert.equal(
    buildAmazonProductUrl('B09XYZ1234', 'hodivo-21'),
    'https://www.amazon.in/dp/B09XYZ1234?tag=hodivo-21',
  );
  assert.equal(buildAmazonProductUrl('invalid', 'hodivo-21'), null);

  assert.equal(
    buildAmazonSearchUrl('UP Police SI previous year papers book', 'hodivo-21'),
    'https://www.amazon.in/s?k=UP%20Police%20SI%20previous%20year%20papers%20book&tag=hodivo-21',
  );
});

test('exact HTTPS hostname allowlist rejects unsafe URLs', () => {
  assert.equal(
    validateProviderUrl(
      'amazon',
      'https://www.amazon.in/dp/B09XYZ1234?tag=hodivo-21',
    ),
    'https://www.amazon.in/dp/B09XYZ1234?tag=hodivo-21',
  );
  assert.equal(
    validateProviderUrl(
      'examatlas',
      'https://examatlas.com/test-series/ssc-cgl-tier1?ref=HODIVO',
    ),
    'https://examatlas.com/test-series/ssc-cgl-tier1?ref=HODIVO',
  );
  assert.equal(
    validateProviderUrl(
      'examatlas',
      'https://www.examatlas.com/test-series/ssc-cgl-tier1?ref=HODIVO',
    ),
    'https://www.examatlas.com/test-series/ssc-cgl-tier1?ref=HODIVO',
  );
  assert.equal(
    validateProviderUrl(
      'examatlas',
      'https://evil.examatlas.com/test-series/ssc-cgl-tier1?ref=HODIVO',
    ),
    null,
  );
  assert.equal(
    validateProviderUrl('amazon', 'http://www.amazon.in/dp/B09XYZ1234'),
    null,
  );
  assert.equal(
    validateProviderUrl(
      'amazon',
      'https://user:pass@www.amazon.in/dp/B09XYZ1234',
    ),
    null,
  );
  assert.equal(
    validateProviderUrl('amazon', 'https://amazon.in.evil.com/dp/B09XYZ1234'),
    null,
  );
  assert.equal(validateProviderUrl('examatlas', 'javascript:alert(1)'), null);
});

test('MIXED mode returns curated Amazon ASIN product + optional contextual search link', () => {
  const res = resolveAffiliateRecommendation(
    {
      examKey: 'ssc-je',
      paperSlug: '2025-ssc-je-civil-paper-1',
      title: 'SSC JE Civil Paper-I 2025',
    },
    FIXTURE_CATALOG,
    ENABLED_CONFIG,
  );
  assert.ok(res);
  assert.equal(res.mode, 'MIXED');
  assert.equal(res.primary.provider, 'Amazon');
  assert.equal(
    res.primary.url,
    'https://www.amazon.in/dp/B09XYZ1234?tag=hodivo-21',
  );
  assert.ok(res.contextualSearch);
  assert.match(
    res.contextualSearch.url,
    /^https:\/\/www\.amazon\.in\/s\?k=.*&tag=hodivo-21$/,
  );
});

test('ExamAtlas mock test defaults to MIXED mode (ExamAtlas primary + Amazon book search secondary)', () => {
  const res = resolveAffiliateRecommendation(
    {
      examKey: 'ibps-rrb-clerk',
      examName: 'IBPS RRB Office Assistant',
      paperSlug: '2024-ibps-rrb-clerk-prelims',
      title: 'IBPS RRB Clerk Prelims 2024',
    },
    FIXTURE_CATALOG,
    ENABLED_CONFIG,
  );
  assert.ok(res);
  assert.equal(res.mode, 'MIXED');
  assert.equal(res.primary.provider, 'ExamAtlas');
  assert.equal(res.primary.resourceType, 'MOCK_TEST');
  assert.equal(res.primary.isFree, true);
  assert.equal(
    res.primary.url,
    'https://examatlas.com/test-series/ibps-rrb-office-assistant-prelims-mock-test?ref=HODIVO',
  );
  assert.ok(res.contextualSearch);
  assert.equal(res.contextualSearch.provider, 'Amazon');
});

test('AUTO mode generates contextual Amazon search link when no curated offer matches', () => {
  const res = resolveAffiliateRecommendation(
    {
      examKey: 'up-police-si',
      examName: 'UP Police Sub Inspector',
      paperSlug: '2025-up-police-si-paper',
      title: 'UP Police SI 2025 Question Paper',
    },
    FIXTURE_CATALOG,
    ENABLED_CONFIG,
  );
  assert.ok(res);
  assert.equal(res.mode, 'AUTO');
  assert.equal(res.primary.provider, 'Amazon');
  assert.match(
    res.primary.url,
    /^https:\/\/www\.amazon\.in\/s\?k=.*UP%20Police.*&tag=hodivo-21$/i,
  );
  assert.equal(res.contextualSearch, null);
});

test('strict discipline matching does not match civil curated offer for electrical paper, falls back to AUTO', () => {
  const res = resolveAffiliateRecommendation(
    {
      examKey: 'ssc-je',
      examName: 'SSC JE',
      paperSlug: '2025-ssc-je-electrical-paper-1',
      title: 'SSC JE Electrical Paper-I 2025',
    },
    FIXTURE_CATALOG,
    ENABLED_CONFIG,
  );
  assert.ok(res);
  assert.equal(res.mode, 'AUTO');
  assert.notEqual(res.primary.id, 'ssc-je-civil-amazon-pyq');
});

test('intentional restrictions (exam exclusion, provider disable, inactive suppression) never fall back to AUTO', () => {
  assert.equal(
    resolveAffiliateRecommendation(
      { examKey: 'excluded-exam', examName: 'Excluded Exam' },
      FIXTURE_CATALOG,
      ENABLED_CONFIG,
    ),
    null,
  );

  assert.equal(
    resolveAffiliateRecommendation(
      { examKey: 'ssc-cgl', examName: 'SSC CGL' },
      FIXTURE_CATALOG,
      ENABLED_CONFIG,
    ),
    null,
  );

  const amazonDisabled: AffiliateConfig = {
    ...ENABLED_CONFIG,
    disabledProviders: new Set(['amazon']),
  };
  assert.equal(
    resolveAffiliateRecommendation(
      { examKey: 'up-police-si', examName: 'UP Police SI' },
      FIXTURE_CATALOG,
      amazonDisabled,
    ),
    null,
  );
});

test('unreliable or generic context hides recommendation', () => {
  assert.equal(
    resolveAffiliateRecommendation(
      { examKey: null, title: 'Assistant' },
      FIXTURE_CATALOG,
      ENABLED_CONFIG,
    ),
    null,
  );
  assert.equal(
    resolveAffiliateRecommendation(
      { examKey: '', postName: 'Clerk' },
      FIXTURE_CATALOG,
      ENABLED_CONFIG,
    ),
    null,
  );
  assert.equal(
    resolveAffiliateRecommendation(
      { examKey: null, postName: 'Technical Assistant' },
      FIXTURE_CATALOG,
      ENABLED_CONFIG,
    ),
    null,
  );
});

test('stored catalog loads safely, prioritizes free ExamAtlas mocks, and enforces strict tier/subject isolation', () => {
  const missing = loadStoredAffiliateOffers(
    '/nonexistent/path/recommendations.json',
  );
  assert.deepEqual(missing.offers, []);

  const stored = loadStoredAffiliateOffers();
  assert.ok(stored.offers.length >= 25);

  // Free RRB NTPC CBT 1 prioritized over paid CBT 1, and never matches CBT 2
  const ntpcCbt1 = resolveAffiliateRecommendation(
    {
      examKey: 'rrb-ntpc',
      examName: 'RRB NTPC',
      title: 'RRB NTPC CBT 1 Question Paper',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(ntpcCbt1);
  assert.equal(ntpcCbt1.mode, 'MIXED');
  assert.equal(ntpcCbt1.primary.isFree, true);
  assert.equal(
    ntpcCbt1.primary.url,
    'https://examatlas.com/test-series/rrb-ntpc-cbt-1-mock-test-2026?ref=HODIVO',
  );

  const ntpcCbt2 = resolveAffiliateRecommendation(
    {
      examKey: 'rrb-ntpc',
      examName: 'RRB NTPC',
      title: 'RRB NTPC CBT 2 Question Paper',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(ntpcCbt2);
  assert.equal(
    ntpcCbt2.primary.url,
    'https://examatlas.com/test-series/rrb-ntpc-cbt-2-mock-test-series-2026?ref=HODIVO',
  );

  // CTET Paper 1 matches Paper 1, while Paper 2 falls back to AUTO Amazon search
  const ctetP1 = resolveAffiliateRecommendation(
    { examKey: 'ctet', examName: 'CTET', title: 'CTET Paper 1 Primary 2025' },
    stored,
    ENABLED_CONFIG,
  );
  assert.equal(
    ctetP1?.primary.url,
    'https://examatlas.com/test-series/ctet-paper-1-test-series-2026?ref=HODIVO',
  );
  const ctetP2 = resolveAffiliateRecommendation(
    {
      examKey: 'ctet',
      examName: 'CTET',
      title: 'CTET Paper 2 Upper Primary 2025',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.equal(ctetP2?.mode, 'AUTO');

  // BPSC TRE subject isolation
  const treSoc = resolveAffiliateRecommendation(
    {
      examKey: 'bpsc-tre',
      examName: 'BPSC TRE 4.0',
      title: 'BPSC TRE Class 11-12 Sociology',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.equal(
    treSoc?.primary.url,
    'https://examatlas.com/test-series/bpsc-tre-4-sociology-class-11-12-mock-test-series?ref=HODIVO',
  );
});

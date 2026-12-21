import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

  // CTET Paper 1 matches ExamAtlas Paper 1, while Paper 2 skips Paper 1 and falls back to Test Series Pro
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
  assert.equal(ctetP2?.mode, 'MIXED');
  assert.equal(ctetP2?.primary.providerKey, 'testseriespro');
  assert.equal(
    ctetP2?.primary.url,
    'https://testseriespro.com/product/teaching-exam-mock-test/?ref=hksoldev',
  );
  assert.equal(ctetP2?.secondaryOffers?.[0]?.providerKey, 'testbook');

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

test('per-provider directory loads verified Testbook, inactive INRDeals Bookchor/QYS6V6, and validates new partner URLs', () => {
  assert.equal(
    fs.existsSync(
      path.resolve(process.cwd(), 'content/affiliates/providers/inrdeals.json'),
    ),
    true,
  );
  assert.equal(
    fs.existsSync(
      path.resolve(process.cwd(), 'content/affiliates/providers/bookchor.json'),
    ),
    false,
  );
  assert.equal(
    validateProviderUrl(
      'testbook',
      'https://testbook.com/ssc-je-ce/test-series',
    ),
    'https://testbook.com/ssc-je-ce/test-series',
  );
  assert.equal(
    validateProviderUrl('testbook', 'https://testbook.com/invite/QYS6V6'),
    'https://testbook.com/invite/QYS6V6',
  );
  assert.equal(
    validateProviderUrl('inrdeals', 'https://inr.li/1dc'),
    'https://inr.li/1dc',
  );
  assert.equal(
    validateProviderUrl('bookchor', 'https://inr.li/1dc'),
    'https://inr.li/1dc',
  );
  assert.equal(
    validateProviderUrl(
      'bookchor',
      'https://linkinr.com/?campaign_id=p9rrMc&inventory_id=Brp2j2&url=https%3A%2F%2Fevil.example.com%2F&sub_id1=hodivo',
    ),
    null,
  );
  assert.equal(
    validateProviderUrl('pw', 'https://www.pw.live/ssc-exams'),
    'https://www.pw.live/ssc-exams',
  );
  assert.equal(
    validateProviderUrl(
      'testseriespro',
      'https://testseriespro.com/product/ssc-exams-mock-test/?ref=hksoldev',
    ),
    'https://testseriespro.com/product/ssc-exams-mock-test/?ref=hksoldev',
  );
  assert.equal(
    validateProviderUrl(
      'testseriespro',
      'https://testseriespro.com/?ref=hksoldev',
    ),
    'https://testseriespro.com/?ref=hksoldev',
  );
  assert.equal(
    validateProviderUrl(
      'testseriespro',
      'https://testseriespro.com/product/ssc-exams-mock-test/?source=hodivo',
    ),
    'https://testseriespro.com/product/ssc-exams-mock-test/?source=hodivo&ref=hksoldev',
  );
  assert.equal(
    validateProviderUrl(
      'testseriespro',
      'https://exam.testseriespro.com/exams/ssc/531',
    ),
    null,
  );
  assert.equal(
    validateProviderUrl(
      'testseriespro',
      'https://evil.testseriespro.com/product/ssc-exams-mock-test/?ref=hksoldev',
    ),
    null,
  );

  const stored = loadStoredAffiliateOffers();
  // Test Series Pro ranks ahead of Testbook for SSC JE Civil even when Testbook has discipline specificity
  const sscJeCivil = resolveAffiliateRecommendation(
    {
      examKey: 'ssc-je',
      examName: 'SSC JE',
      discipline: 'civil',
      title: 'SSC JE Civil Paper-I 2025',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(sscJeCivil);
  assert.equal(sscJeCivil.mode, 'MIXED');
  assert.equal(sscJeCivil.primary.providerKey, 'testseriespro');
  assert.equal(
    sscJeCivil.primary.url,
    'https://testseriespro.com/product/graduate-engineering-mock-test/?ref=hksoldev',
  );
  assert.equal(sscJeCivil.secondaryOffers?.[0]?.providerKey, 'testbook');
  assert.equal(sscJeCivil.contextualSearch?.providerKey, 'amazon');

  // If neither ExamAtlas nor Test Series Pro matches, fall back to Testbook
  const testbookFallback = resolveAffiliateRecommendation(
    {
      examKey: 'ssc-je',
      examName: 'SSC JE',
      discipline: 'civil',
      title: 'SSC JE Civil Paper-I 2025',
    },
    stored,
    {
      ...ENABLED_CONFIG,
      disabledProviders: new Set(['examatlas', 'testseriespro']),
    },
  );
  assert.ok(testbookFallback);
  assert.equal(testbookFallback.primary.providerKey, 'testbook');
  assert.equal(
    testbookFallback.primary.url,
    'https://testbook.com/invite/QYS6V6',
  );
  assert.equal(testbookFallback.primary.referralCode, 'QYS6V6');

  // Active Bookchor INRDeals store offer is loaded from inrdeals.json
  assert.equal(
    stored.offers.some((o) => o.id === 'bookchor-inrdeals-store' && o.active),
    true,
  );
});

test('examKey aliases resolve cbse-ctet, bseb-bihar-stet, and rrb-ntpc cycle variants', () => {
  const stored = loadStoredAffiliateOffers();

  const cbseCtetP1 = resolveAffiliateRecommendation(
    {
      examKey: 'cbse-ctet',
      examName: 'Central Teacher Eligibility Test (CTET)',
      title: 'CTET Paper 1 Primary 2025',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.equal(
    cbseCtetP1?.primary.url,
    'https://examatlas.com/test-series/ctet-paper-1-test-series-2026?ref=HODIVO',
  );
  // ExamAtlas primary + Test Series Pro then Testbook secondary when all match the same exam
  assert.deepEqual(
    cbseCtetP1?.secondaryOffers?.map((o) => o.providerKey),
    ['testseriespro', 'testbook'],
  );
  assert.equal(
    cbseCtetP1?.secondaryOffers?.[0]?.url,
    'https://testseriespro.com/product/teaching-exam-mock-test/?ref=hksoldev',
  );
  assert.equal(
    cbseCtetP1?.secondaryOffers?.[1]?.url,
    'https://testbook.com/invite/QYS6V6',
  );

  // SSC CPO SI aliases to ssc-cpo (Test Series Pro before Testbook), never falling back to SSC CGL
  const sscCpo = resolveAffiliateRecommendation(
    {
      examKey: 'ssc-cpo-si',
      examName: 'SSC CPO SI',
      title: 'SSC CPO SI 2025 Paper-II Tentative Answer Key',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.equal(sscCpo?.primary.providerKey, 'testseriespro');
  assert.equal(
    sscCpo?.primary.url,
    'https://testseriespro.com/product/ssc-exams-mock-test/?ref=hksoldev',
  );
  assert.equal(sscCpo?.secondaryOffers?.[0]?.providerKey, 'testbook');
  assert.match(
    sscCpo?.contextualSearch?.title ?? '',
    /Previous Year Solved Papers/,
  );

  const rrbNtpcCycle = resolveAffiliateRecommendation(
    {
      examKey: 'rrb-ntpc-undergraduate-cen-07',
      examName: 'RRB NTPC Undergraduate',
      stageOrPaper: 'cbt 1',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.equal(
    rrbNtpcCycle?.primary.url,
    'https://examatlas.com/test-series/rrb-ntpc-cbt-1-mock-test-2026?ref=HODIVO',
  );

  // Excluding either canonical or aliased examKey blocks recommendations
  const excludedConfig: AffiliateConfig = {
    ...ENABLED_CONFIG,
    excludedExamKeys: new Set(['ctet']),
  };
  assert.equal(
    resolveAffiliateRecommendation(
      { examKey: 'cbse-ctet', title: 'CTET Paper 1 Primary 2025' },
      stored,
      excludedConfig,
    ),
    null,
  );
});

test('internships, apprenticeships, contractual, and niche posts return relevant Amazon preparation books', () => {
  const stored = loadStoredAffiliateOffers();
  const cases = [
    {
      context: {
        examKey: null,
        postName: 'PM Internship Scheme 2026 Stipend Online Apply',
      },
      expectedTitle: /Aptitude, Interview & Career Preparation Books/,
      expectedQuery: /aptitude.*interview.*books/i,
    },
    {
      context: {
        examKey: null,
        postName: 'RBI Summer Internship 2027 Rs. 25,000 Stipend',
        organization: 'Reserve Bank of India',
      },
      expectedTitle: /Banking, Finance & Interview Preparation Books/,
      expectedQuery: /RBI.*banking.*interview.*books/i,
    },
    {
      context: {
        examKey: null,
        postName: 'Digital India Corporation Paid Internship 2026',
      },
      expectedTitle: /Technical Interview, Coding & Aptitude Books/,
      expectedQuery: /technical.*coding.*aptitude.*books/i,
    },
    {
      context: {
        examKey: null,
        postName: 'NICSI Winter Paid Internship 2026-27 Apply Online',
      },
      expectedTitle: /Technical Interview, Coding & Aptitude Books/,
      expectedQuery: /technical.*coding.*aptitude.*books/i,
    },
    {
      context: {
        examKey: null,
        postName: 'DRDO SAG Delhi Paid Internship 2027 Apply Online',
      },
      expectedTitle: /Technical Interview, Coding & Aptitude Books/,
      expectedQuery: /technical.*coding.*aptitude.*books/i,
    },
    {
      context: {
        examKey: 'ccl-apprentice',
        postName:
          'Central Coalfields Limited (CCL) Trade, Fresher, Technician & Graduate Apprentice Recruitment 2026-27',
      },
      expectedTitle: /Apprentice/i,
      expectedQuery: /apprentice.*books/i,
    },
    {
      context: {
        examKey: 'bhu-non-teaching-group-c',
        postName: 'Junior Assistant (Medical Record) (Code 26036)',
        title: 'Junior Assistant (Medical Record) (Code 26036)',
      },
      expectedTitle: /Junior Assistant.*Books/i,
      expectedQuery: /Junior.*Assistant.*books?/i,
    },
    {
      context: {
        examKey: 'iih-project-intern-research-assistant',
        postName:
          'IIH Contractual Project Interns, Research Assistants & Project Assistants Recruitment 2026',
      },
      expectedTitle: /Preparation Books/,
      expectedQuery: /preparation.*books/i,
    },
    {
      context: {
        examKey: null,
        postName: 'Bank of Baroda Contractual Professionals Recruitment 2026',
      },
      expectedTitle: /Bank of Baroda.*Books/i,
      expectedQuery: /Bank.*Baroda.*books/i,
    },
  ];

  for (const item of cases) {
    const rec = resolveAffiliateRecommendation(
      item.context,
      stored,
      ENABLED_CONFIG,
    );
    assert.ok(
      rec,
      `Expected recommendation for ${item.context.examKey ?? item.context.postName}`,
    );
    assert.equal(rec.mode, 'AUTO');
    assert.equal(rec.primary.providerKey, 'amazon');
    assert.equal(rec.primary.ctaLabel, 'Browse preparation books');
    assert.match(rec.primary.title, item.expectedTitle);
    assert.match(
      decodeURIComponent(rec.primary.url),
      /amazon\.in\/s\?k=.*&tag=hodivo-21/,
    );
    assert.match(decodeURIComponent(rec.primary.url), item.expectedQuery);
  }
});

test('unmapped and missing-examKey recruitments resolve curated or Amazon book recommendations', () => {
  const stored = loadStoredAffiliateOffers();

  const biharStet = resolveAffiliateRecommendation(
    {
      examKey: null,
      postName: 'Bihar STET 2026 Eligibility Test Syllabus Key',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(biharStet);
  assert.equal(biharStet.primary.providerKey, 'testseriespro');
  assert.match(
    biharStet.contextualSearch?.url ?? '',
    /Bihar%20STET%20previous%20year%20papers%20book/,
  );

  const upPgt = resolveAffiliateRecommendation(
    {
      examKey: null,
      postName:
        'UPESSC UP PGT Lecturer Recruitment 2026 (2,607 Posts) Syllabus',
      organization:
        'Uttar Pradesh Education Service Selection Commission (UPESSC), Prayagraj',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(upPgt);
  assert.equal(upPgt.primary.providerKey, 'testseriespro');
  assert.match(
    upPgt.contextualSearch?.url ?? '',
    /UP%20PGT%20previous%20year%20papers%20book/,
  );

  const upesscPgtAliased = resolveAffiliateRecommendation(
    {
      examKey: 'upessc-up-pgt',
      postName: 'UPESSC UP PGT Lecturer Recruitment 2026',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(upesscPgtAliased);
  assert.equal(upesscPgtAliased.primary.providerKey, 'testseriespro');

  const bpscArt = resolveAffiliateRecommendation(
    {
      examKey: null,
      postName: 'BPSC District Art & Culture Officer 2026 Apply Online',
      organization: 'Bihar Public Service Commission',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(bpscArt);
  assert.equal(bpscArt.primary.providerKey, 'amazon');
  assert.match(
    decodeURIComponent(bpscArt.primary.url),
    /BPSC District Art & Culture Officer/i,
  );

  const bpscAgri = resolveAffiliateRecommendation(
    {
      examKey: null,
      postName: 'BPSC Agriculture Dept Recruitment 2026 Apply Online',
      organization: 'Bihar Public Service Commission',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(bpscAgri);
  assert.equal(bpscAgri.primary.providerKey, 'amazon');
  assert.match(decodeURIComponent(bpscAgri.primary.url), /BPSC Agriculture/i);

  const policeFireman = resolveAffiliateRecommendation(
    {
      examKey: null,
      postName:
        'District Police Constable / PAC / IRB Constable / Fireman 2026',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(policeFireman);
  assert.equal(policeFireman.primary.providerKey, 'amazon');
  assert.match(
    decodeURIComponent(policeFireman.primary.url),
    /Police Constable.*Fireman/i,
  );

  const navyCadet = resolveAffiliateRecommendation(
    {
      examKey: null,
      postName: 'Indian Navy 10+2 B.Tech Cadet Entry 2027 Apply Online',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(navyCadet);
  assert.equal(navyCadet.primary.providerKey, 'amazon');
  assert.equal(navyCadet.primary.ctaLabel, 'Browse preparation books');
  assert.match(
    decodeURIComponent(navyCadet.primary.url),
    /SSB interview Indian Navy/i,
  );
});

test('recognized exams with noisy database titles normalize to clean Amazon queries and infer missing examKeys', () => {
  const stored = loadStoredAffiliateOffers();

  const afcat = resolveAffiliateRecommendation(
    {
      examKey: null,
      postName:
        'AFCAT 01/2027 - Flying Branch (Course No. 223/28F/SSC/M&W & NCC Special Entry)',
      title:
        'AFCAT 01/2027 - Flying Branch (Course No. 223/28F/SSC/M&W & NCC Special Entry)',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(afcat);
  assert.equal(afcat.primary.providerKey, 'testseriespro');
  assert.equal(
    afcat.primary.url,
    'https://testseriespro.com/product/defense-and-police-exams-mock-test/?ref=hksoldev',
  );
  assert.equal(
    afcat.contextualSearch?.url,
    'https://www.amazon.in/s?k=AFCAT%20previous%20year%20papers%20book&tag=hodivo-21',
  );

  const dsssbMts = resolveAffiliateRecommendation(
    {
      examKey: null,
      postName:
        'Multi-Tasking Staff — Directorate of Education (General Duty) (Post Code 810/26)',
      organization: 'DSSSB Advertisement 06/2026 — JE Electrical and MTS',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(dsssbMts);
  assert.equal(dsssbMts.primary.providerKey, 'testseriespro');
  assert.equal(
    dsssbMts.contextualSearch?.url,
    'https://www.amazon.in/s?k=DSSSB%20MTS%20previous%20year%20papers%20book&tag=hodivo-21',
  );

  const dsssbJe = resolveAffiliateRecommendation(
    {
      examKey: null,
      postName:
        'Junior Engineer (Electrical) — Municipal Corporation of Delhi (Post Code 809/26)',
      organization: 'DSSSB Advertisement 06/2026 — JE Electrical and MTS',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(dsssbJe);
  assert.equal(dsssbJe.primary.providerKey, 'testseriespro');
  assert.equal(
    dsssbJe.contextualSearch?.url,
    'https://www.amazon.in/s?k=DSSSB%20JE%20Electrical%20previous%20year%20papers%20book&tag=hodivo-21',
  );

  const upConstable = resolveAffiliateRecommendation(
    {
      examKey: 'up-police-constable',
      examName:
        'UP Police Constable (Civil Police & Special Security Force) Direct Recruitment 2026',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.equal(
    upConstable?.contextualSearch?.url,
    'https://www.amazon.in/s?k=UP%20Police%20Constable%20previous%20year%20papers%20book&tag=hodivo-21',
  );

  const rbiGradeA = resolveAffiliateRecommendation(
    {
      examKey: 'rbi-grade-a',
      examName:
        "RBI Officers in Grade 'A' (Direct Recruit) (General) - Combined Seniority Group (CSG) Cadre",
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(rbiGradeA);
  assert.equal(rbiGradeA.primary.providerKey, 'testseriespro');
  assert.equal(
    rbiGradeA.contextualSearch?.url,
    'https://www.amazon.in/s?k=RBI%20Grade%20A%20previous%20year%20papers%20book&tag=hodivo-21',
  );

  const upscNda = resolveAffiliateRecommendation(
    {
      examKey: 'upsc-nda',
      postName:
        'UPSC NDA & NA (I) 2027 - National Defence Academy Army Wing (159th Course)',
    },
    stored,
    ENABLED_CONFIG,
  );
  assert.ok(upscNda);
  assert.equal(upscNda.primary.providerKey, 'testseriespro');
  assert.equal(
    upscNda.contextualSearch?.url,
    'https://www.amazon.in/s?k=UPSC%20NDA%20previous%20year%20papers%20book&tag=hodivo-21',
  );
});

test('the CDB LDC listing suppresses its unproductive book search', () => {
  const context = {
    examKey: 'cdb-direct-recruitment',
    postName: 'Coconut Development Board Recruitment 2026 (35 Posts) LDC',
    organization: 'Coconut Development Board',
  };
  assert.equal(
    resolveAffiliateRecommendation(
      context,
      loadStoredAffiliateOffers(),
      ENABLED_CONFIG,
    ),
    null,
  );
});

test('strict stage recommendations exclude completed stages and generic search', () => {
  const recommendation = resolveAffiliateRecommendation(
    {
      examKey: 'ibps-rrb-clerk',
      title: 'Prelims result',
      stageOrPaper: 'mains',
      requireExactStage: true,
    },
    FIXTURE_CATALOG,
    ENABLED_CONFIG,
  );
  assert.equal(recommendation, null);
});

test('distinct curated Amazon products can appear together without duplicate destinations', () => {
  const first = FIXTURE_CATALOG.offers[0];
  const recommendation = resolveAffiliateRecommendation(
    { examKey: 'ssc-je', discipline: 'civil' },
    {
      ...FIXTURE_CATALOG,
      offers: [
        first,
        { ...first, id: 'same-product' },
        { ...first, id: 'civil-reference', asin: 'B09XYZ1235' },
      ],
    },
    ENABLED_CONFIG,
  );
  assert.deepEqual(
    recommendation?.secondaryOffers?.map((offer) => offer.id),
    ['civil-reference'],
  );
});

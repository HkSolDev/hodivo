import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  flattenImportItems,
  mergeReviewedDetails,
  validateImportItem,
  ImportItemError,
} from '../src/lib/researched-jobs-validation.js';
import {
  normalizeCategoryIdentifier,
  normalizeCategoryWiseVacancies,
} from '../src/lib/vacancy-normalization.js';

function makeBaseBundle(overrides?: {
  posts?: Record<string, unknown>[];
  researchDetails?: Record<string, unknown>;
}) {
  return {
    source: {
      name: 'Central Recruitment Board',
      url: 'https://crb.gov.in/notices/advt-01-2026',
      officialSiteUrl: 'https://crb.gov.in',
    },
    researchDetails: {
      advertisementNumber: 'CRB-01/2026',
      officialPostedDate: '2026-11-01',
      locations: ['All India'],
      employmentType: 'Permanent',
      pay: {
        minimum_amount: 35400,
        maximum_amount: 112400,
        currency: 'INR',
        period: 'MONTH',
      },
      ...(overrides?.researchDetails ?? {}),
    },
    posts: overrides?.posts ?? [
      {
        postName: 'Assistant Section Officer',
        organization: 'Central Recruitment Board',
        vacancies: 100,
        payLevel: 'Level-6',
        minAge: 21,
        maxAge: 30,
        applicationLastDate: '2026-12-31',
        educationRequired: 'Bachelor Degree',
        minEducationLevel: 'BACHELORS',
      },
    ],
  };
}

function validatePost(bundle: Record<string, unknown>, postIndex = 0) {
  const posts = bundle.posts as Record<string, unknown>[];
  return validateImportItem(
    {
      itemIndex: postIndex,
      bundleIndex: 0,
      postIndex,
      bundle,
      post: posts[postIndex],
    },
    false,
  );
}

await test('1-5: Standard UR/OBC/SC/ST/EWS, explicit zero, missing counts, null & empty breakdown', () => {
  // 1. Standard UR/OBC/SC/ST/EWS distribution
  const stdBundle = makeBaseBundle({
    posts: [
      {
        postName: 'Inspector',
        vacancies: 100,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          category_wise_vacancies: [
            { category: 'UR', count: 40 },
            { category: 'OBC', count: 27 },
            { category: 'SC', count: 15 },
            { category: 'ST', count: 8 },
            { category: 'EWS', count: 10 },
          ],
          vacancy_breakdown: null,
        },
      },
    ],
  });
  const stdRes = validatePost(stdBundle);
  assert.equal(stdRes.vacancies, 100);
  assert.equal(stdRes.reviewedDetails.vacancies, 100);
  assert.deepEqual(stdRes.reviewedDetails.category_wise_vacancies, [
    { category: 'UR', count: 40 },
    { category: 'OBC', count: 27 },
    { category: 'SC', count: 15 },
    { category: 'ST', count: 8 },
    { category: 'EWS', count: 10 },
  ]);
  // 4. Null vacancy breakdown
  assert.equal(stdRes.reviewedDetails.vacancy_breakdown, null);

  // 2. Explicit zero vacancies & 3. Missing category counts (null preserved, never 0)
  const zeroAndNullBundle = makeBaseBundle({
    posts: [
      {
        postName: 'Scientist-C',
        vacancies: 1,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          category_wise_vacancies: [
            { category: 'UR', count: 0 },
            { category: 'OBC', count: 0 },
            { category: 'SC', count: null },
            { category: 'ST', count: 1 },
          ],
          // 5. Empty vacancy breakdown
          vacancy_breakdown: [],
        },
      },
    ],
  });
  const zeroRes = validatePost(zeroAndNullBundle);
  assert.deepEqual(zeroRes.reviewedDetails.category_wise_vacancies, [
    { category: 'UR', count: 0 },
    { category: 'OBC', count: 0 },
    { category: 'SC', count: null },
    { category: 'ST', count: 1 },
  ]);
  assert.equal(zeroRes.reviewedDetails.vacancy_breakdown, null);
});

await test('6-8: Valid legacy arrays, recognized legacy category-count objects, unsupported malformed objects', () => {
  // 6. Valid legacy vacancy arrays
  const legacyArrBundle = makeBaseBundle({
    posts: [
      {
        postName: 'Junior Engineer',
        vacancies: 50,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          vacancy_breakdown: [
            { category: 'UR', count: 30, region_or_organisation: 'North Zone' },
            {
              category: 'OBC',
              count: 20,
              region_or_organisation: 'North Zone',
            },
          ],
        },
      },
    ],
  });
  const legacyArrRes = validatePost(legacyArrBundle);
  assert.ok(Array.isArray(legacyArrRes.reviewedDetails.vacancy_breakdown));
  assert.equal(
    (legacyArrRes.reviewedDetails.vacancy_breakdown as unknown[]).length,
    2,
  );

  // 7. Recognized legacy category-count object normalized to array
  const legacyObjBundle = makeBaseBundle({
    posts: [
      {
        postName: 'Clerk',
        vacancies: 67,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          vacancy_breakdown: { UR: 40, OBC: 27 },
        },
      },
    ],
  });
  const legacyObjRes = validatePost(legacyObjBundle);
  assert.ok(Array.isArray(legacyObjRes.reviewedDetails.vacancy_breakdown));
  assert.deepEqual(legacyObjRes.reviewedDetails.vacancy_breakdown, [
    { category: 'UR', count: 40, reservation_type: 'vertical' },
    { category: 'OBC', count: 27, reservation_type: 'vertical' },
  ]);

  // 8. Unsupported malformed object structure rejected
  const malformedObjBundle = makeBaseBundle({
    posts: [
      {
        postName: 'Specialist Officer',
        vacancies: 20,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          vacancy_breakdown: { male: { UR: 10, OBC: 5 }, notes: 'see pdf' },
        },
      },
    ],
  });
  assert.throws(
    () => validatePost(malformedObjBundle),
    (err: unknown) =>
      err instanceof ImportItemError &&
      err.errorCode === 'invalid_vacancy_breakdown',
  );
});

await test('9-16: Category normalization aliases, false-positive prevention, horizontal exclusion, state-specific categories', () => {
  // 9-12: Verified aliases
  assert.deepEqual(normalizeCategoryIdentifier('OBC-NCL'), {
    canonical: 'OBC',
    reservationType: 'vertical',
    originalLabel: 'OBC-NCL',
  });
  assert.deepEqual(normalizeCategoryIdentifier('OBC_NCL'), {
    canonical: 'OBC',
    reservationType: 'vertical',
    originalLabel: 'OBC_NCL',
  });
  assert.deepEqual(normalizeCategoryIdentifier('Scheduled Caste (SC)'), {
    canonical: 'SC',
    reservationType: 'vertical',
    originalLabel: 'Scheduled Caste (SC)',
  });
  assert.deepEqual(normalizeCategoryIdentifier('Scheduled Tribe (ST)'), {
    canonical: 'ST',
    reservationType: 'vertical',
    originalLabel: 'Scheduled Tribe (ST)',
  });
  assert.deepEqual(normalizeCategoryIdentifier('General'), {
    canonical: 'UR',
    reservationType: 'vertical',
    originalLabel: 'General',
  });

  // 13. General Recruitment false-positive prevention
  for (const phrase of [
    'General Recruitment',
    'General Duty',
    'General Administration',
    'General Science',
    'General Manager',
    'General Department',
  ]) {
    const res = normalizeCategoryIdentifier(phrase);
    assert.equal(res, null, `Expected "${phrase}" not to map to UR`);
  }

  // 14. SC-PwBD excluded from SC vertical totals
  assert.throws(
    () =>
      normalizeCategoryWiseVacancies([
        { category: 'SC', count: 10 },
        { category: 'SC-PwBD', count: 2 },
      ]),
    /invalid|horizontal|category/i,
  );

  // 15. Horizontal reservation double-count prevention (100 vertical + 14 horizontal != 114)
  const horizBundle = makeBaseBundle({
    posts: [
      {
        postName: 'Section Officer',
        vacancies: 100,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          category_wise_vacancies: [
            { category: 'UR', count: 40 },
            { category: 'OBC', count: 27 },
            { category: 'SC', count: 15 },
            { category: 'ST', count: 8 },
            { category: 'EWS', count: 10 },
          ],
          vacancy_breakdown: [
            { category: 'PwBD', count: 4, reservation_type: 'horizontal' },
            {
              category: 'Ex-Servicemen',
              count: 10,
              reservation_type: 'horizontal',
            },
          ],
        },
      },
    ],
  });
  const horizRes = validatePost(horizBundle);
  assert.equal(horizRes.vacancies, 100);
  assert.equal(
    (horizRes.reviewedDetails.vacancy_breakdown as unknown[]).length,
    2,
  );

  // 16. State-specific categories preserved without collapsing into OBC/UR
  const stateBundle = makeBaseBundle({
    posts: [
      {
        postName: 'State Clerk',
        vacancies: 100,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          category_wise_vacancies: [
            { category: 'UR', count: 40 },
            { category: 'EBC', count: 20 },
            { category: 'BC-I', count: 15 },
            { category: 'BC-II', count: 10 },
            { category: 'SC', count: 10 },
            { category: 'ST', count: 5 },
          ],
        },
      },
    ],
  });
  const stateRes = validatePost(stateBundle);
  assert.deepEqual(stateRes.reviewedDetails.category_wise_vacancies, [
    { category: 'UR', count: 40 },
    { category: 'EBC', count: 20 },
    { category: 'BC-I', count: 15 },
    { category: 'BC-II', count: 10 },
    { category: 'SC', count: 10 },
    { category: 'ST', count: 5 },
  ]);
});

await test('17-20: Multi-post postIndex filtering, missing postIndex, ambiguous unindexed multi-post rows', () => {
  // 17 & 18. Multiple rows for postIndex 0, distinct row for postIndex 1, missing postIndex 2
  const multiBundle = makeBaseBundle({
    researchDetails: {
      vacancyBreakdown: [
        { postIndex: 0, category: 'UR', count: 40 },
        { postIndex: 0, category: 'OBC', count: 27 },
        { postIndex: 1, category: 'UR', count: 15 },
      ],
    },
    posts: [
      { postName: 'Post A', vacancies: 67, applicationLastDate: '2026-12-31' },
      { postName: 'Post B', vacancies: 15, applicationLastDate: '2026-12-31' },
      { postName: 'Post C', vacancies: 10, applicationLastDate: '2026-12-31' },
    ],
  });

  const post0 = validatePost(multiBundle, 0);
  const post1 = validatePost(multiBundle, 1);
  const post2 = validatePost(multiBundle, 2);

  assert.deepEqual(post0.reviewedDetails.vacancy_breakdown, [
    { category: 'UR', count: 40, reservation_type: 'vertical' },
    { category: 'OBC', count: 27, reservation_type: 'vertical' },
  ]);
  assert.deepEqual(post1.reviewedDetails.vacancy_breakdown, [
    { category: 'UR', count: 15, reservation_type: 'vertical' },
  ]);
  // 19. Missing postIndex match receives null, NEVER the whole notification array
  assert.equal(post2.reviewedDetails.vacancy_breakdown, null);

  // 20. Ambiguous unindexed rows in a multi-post bundle rejected
  const ambiguousBundle = makeBaseBundle({
    researchDetails: {
      vacancyBreakdown: [
        { category: 'UR', count: 40 },
        { category: 'OBC', count: 27 },
      ],
    },
    posts: [
      { postName: 'Post A', vacancies: 67, applicationLastDate: '2026-12-31' },
      { postName: 'Post B', vacancies: 15, applicationLastDate: '2026-12-31' },
    ],
  });
  assert.throws(
    () => validatePost(ambiguousBundle, 0),
    (err: unknown) =>
      err instanceof ImportItemError &&
      err.errorCode === 'ambiguous_vacancy_breakdown',
  );
});

await test('21-27: Totals consistency, partial sums, exceeding totals, negative/decimal, duplicate category, conflicting totals', () => {
  // 21. Complete totals matching -> passes (tested in test 1)
  // 22. Partial totals below official vacancy count -> allowed
  const partialBundle = makeBaseBundle({
    posts: [
      {
        postName: 'Assistant',
        vacancies: 100,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          category_wise_vacancies: [
            { category: 'UR', count: 40 },
            { category: 'SC', count: 15 },
          ],
        },
      },
    ],
  });
  const partialRes = validatePost(partialBundle);
  assert.equal(partialRes.vacancies, 100);

  // 23. Category totals exceeding official count -> rejected
  const exceedBundle = makeBaseBundle({
    posts: [
      {
        postName: 'Assistant',
        vacancies: 50,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          category_wise_vacancies: [
            { category: 'UR', count: 40 },
            { category: 'OBC', count: 27 },
          ],
        },
      },
    ],
  });
  assert.throws(
    () => validatePost(exceedBundle),
    (err: unknown) =>
      err instanceof ImportItemError &&
      err.errorCode === 'category_vacancies_exceed_total',
  );

  // 24. Negative count rejection
  assert.throws(
    () => normalizeCategoryWiseVacancies([{ category: 'UR', count: -1 }]),
    /non-negative|integer/i,
  );

  // 25. Decimal count rejection
  assert.throws(
    () => normalizeCategoryWiseVacancies([{ category: 'UR', count: 12.5 }]),
    /integer/i,
  );

  // 26. Duplicate canonical category rejection (UR + General)
  assert.throws(
    () =>
      normalizeCategoryWiseVacancies([
        { category: 'UR', count: 20 },
        { category: 'General', count: 10 },
      ]),
    /duplicate/i,
  );

  // 27. Conflicting official totals (posts[].vacancies vs reviewedDetails.vacancies)
  const conflictBundle = makeBaseBundle({
    posts: [
      {
        postName: 'Assistant',
        vacancies: 100,
        applicationLastDate: '2026-12-31',
        reviewedDetails: {
          vacancies: 80,
        },
      },
    ],
  });
  assert.throws(
    () => validatePost(conflictBundle),
    (err: unknown) =>
      err instanceof ImportItemError &&
      err.errorCode === 'conflicting_vacancies_total',
  );
});

await test('28-34: Safe merge, zero preservation, idempotency, regional preservation, authorized correction, unrelated fields intact', () => {
  const existing = {
    vacancies: 100,
    category_wise_vacancies: [
      { category: 'UR', count: 40 },
      { category: 'OBC', count: 0 },
      { category: 'SC', count: null },
    ],
    vacancy_breakdown: [
      {
        category: 'UR',
        count: 25,
        state: 'Uttar Pradesh',
        district: 'Lucknow',
        reservation_type: 'vertical',
      },
      {
        category: 'UR',
        count: 15,
        state: 'Bihar',
        district: 'Patna',
        reservation_type: 'vertical',
      },
    ],
    official_syllabus: [{ subject: 'Reasoning', topics: ['Puzzles'] }],
    youtube_resources: [
      { title: 'Prep', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    ],
  };

  // 28. Existing valid data protected from empty/null imports
  const mergedEmpty = mergeReviewedDetails(existing, {
    category_wise_vacancies: [],
    vacancy_breakdown: [],
  });
  assert.deepEqual(
    mergedEmpty.category_wise_vacancies,
    existing.category_wise_vacancies,
  );
  assert.deepEqual(mergedEmpty.vacancy_breakdown, existing.vacancy_breakdown);

  // 29. Existing zero counts preserved when incoming has null; null filled when incoming has number
  const mergedPartial = mergeReviewedDetails(existing, {
    category_wise_vacancies: [
      { category: 'OBC', count: null },
      { category: 'SC', count: 15 },
      { category: 'ST', count: 8 },
    ],
  });
  assert.deepEqual(mergedPartial.category_wise_vacancies, [
    { category: 'UR', count: 40 },
    { category: 'OBC', count: 0 },
    { category: 'SC', count: 15 },
    { category: 'ST', count: 8 },
  ]);

  // 30. Idempotent repeated imports (no duplicate rows)
  const mergedIdempotent = mergeReviewedDetails(existing, {
    category_wise_vacancies: existing.category_wise_vacancies,
    vacancy_breakdown: existing.vacancy_breakdown,
  });
  assert.deepEqual(
    mergedIdempotent.category_wise_vacancies,
    existing.category_wise_vacancies,
  );
  assert.deepEqual(
    mergedIdempotent.vacancy_breakdown,
    existing.vacancy_breakdown,
  );

  // 31. Regional rows preserved without collapsing by category alone
  const mergedRegional = mergeReviewedDetails(existing, {
    vacancy_breakdown: [
      {
        category: 'UR',
        count: 10,
        state: 'Rajasthan',
        district: 'Jaipur',
        reservation_type: 'vertical',
      },
    ],
  });
  assert.equal((mergedRegional.vacancy_breakdown as unknown[]).length, 3);

  // 32. Authorized correction (allowVacancyOverwrite: true) replaces verified data
  const mergedCorrected = mergeReviewedDetails(
    existing,
    {
      category_wise_vacancies: [
        { category: 'UR', count: 50 },
        { category: 'OBC', count: 30 },
      ],
    },
    true,
    { allowVacancyOverwrite: true },
  );
  assert.deepEqual(mergedCorrected.category_wise_vacancies, [
    { category: 'UR', count: 50 },
    { category: 'OBC', count: 30 },
    { category: 'SC', count: null },
  ]);

  // Malformed existing vacancy_breakdown object repaired by incoming valid array
  const repaired = mergeReviewedDetails(
    { vacancy_breakdown: { bad: 'object' } },
    { vacancy_breakdown: [{ category: 'UR', count: 10 }] },
  );
  assert.deepEqual(repaired.vacancy_breakdown, [{ category: 'UR', count: 10 }]);

  // 34. Unrelated fields unchanged
  assert.deepEqual(mergedPartial.official_syllabus, existing.official_syllabus);
  assert.deepEqual(mergedPartial.youtube_resources, existing.youtube_resources);
});

await test('Fixtures A-I: All 9 example research fixtures parse and pass validateImportItem', () => {
  const fixturePath = path.resolve(
    process.cwd(),
    'docs/fixtures/vacancy-research-examples.json',
  );
  const bundles = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as unknown[];
  assert.equal(bundles.length, 9);

  const items = flattenImportItems(bundles);
  assert.equal(items.length, 10);

  for (const item of items) {
    assert.equal(item.preError, undefined);
    const validated = validateImportItem(item, false);
    assert.ok(validated.postName.length > 0);
    if (validated.reviewedDetails.vacancy_breakdown !== null) {
      assert.ok(Array.isArray(validated.reviewedDetails.vacancy_breakdown));
    }
  }
});

await test('Follow-up Bug 1: Ordinary HTTP reimport preserves omitted categories, flags conflicting counts, and keeps unrelated scalar overwrites', () => {
  const existing = {
    vacancies: 100,
    pay_level: 'Level-5',
    category_wise_vacancies: [
      { category: 'UR', count: 80 },
      { category: 'SC', count: 20 },
    ],
  };

  // Ordinary HTTP update (overwriteScalars=true, allowVacancyOverwrite=false) with only SC: 20
  const merged = mergeReviewedDetails(
    existing,
    {
      pay_level: 'Level-6',
      category_wise_vacancies: [{ category: 'SC', count: 20 }],
    },
    true,
  );
  // Unrelated scalar still overwrites as before
  assert.equal(merged.pay_level, 'Level-6');
  // Omitted UR: 80 MUST be preserved
  assert.deepEqual(merged.category_wise_vacancies, [
    { category: 'UR', count: 80 },
    { category: 'SC', count: 20 },
  ]);

  // Conflicting count on ordinary update MUST throw
  assert.throws(
    () =>
      mergeReviewedDetails(
        existing,
        {
          category_wise_vacancies: [{ category: 'UR', count: 70 }],
        },
        true,
      ),
    /conflict/i,
  );
});

await test('Follow-up Bug 2 & 3: Post-merge total reconciliation, explicit zero preservation, and merged sum > total rejection', async () => {
  const mod = (await import('../src/lib/vacancy-normalization.js')) as Record<
    string,
    unknown
  >;
  assert.equal(
    typeof mod.prepareMergedPostVacancies,
    'function',
    'Expected shared prepareMergedPostVacancies helper',
  );
  const prepareMergedPostVacancies = mod.prepareMergedPostVacancies as (
    params: Record<string, unknown>,
  ) => { vacancies: number | null; reviewedDetails: Record<string, unknown> };

  // Bug 2a: Existing explicit 0 total preserved when incoming is null
  const keepZero = prepareMergedPostVacancies({
    existingVacancies: 0,
    existingReviewedDetails: { vacancies: 0 },
    incomingVacancies: null,
    incomingReviewedDetails: { vacancies: null },
    overwriteScalars: false,
    allowVacancyOverwrite: false,
  });
  assert.equal(keepZero.vacancies, 0);
  assert.equal(keepZero.reviewedDetails.vacancies, 0);

  // Bug 2b: Missing existing total filled from reviewedDetails.vacancies
  const fillMissing = prepareMergedPostVacancies({
    existingVacancies: null,
    existingReviewedDetails: {},
    incomingVacancies: null,
    incomingReviewedDetails: { vacancies: 100 },
    overwriteScalars: false,
    allowVacancyOverwrite: false,
  });
  assert.equal(fillMissing.vacancies, 100);
  assert.equal(fillMissing.reviewedDetails.vacancies, 100);

  // Bug 2c: Conflicting official total rejected on ordinary update
  assert.throws(
    () =>
      prepareMergedPostVacancies({
        existingVacancies: 100,
        existingReviewedDetails: { vacancies: 100 },
        incomingVacancies: 120,
        incomingReviewedDetails: { vacancies: 120 },
        overwriteScalars: true,
        allowVacancyOverwrite: false,
      }),
    /conflict/i,
  );

  // Bug 3: Existing 100-seat post with UR 80 + incoming SC 40 -> merged sum 120 > 100 -> rejected
  assert.throws(
    () =>
      prepareMergedPostVacancies({
        existingVacancies: 100,
        existingReviewedDetails: {
          vacancies: 100,
          category_wise_vacancies: [{ category: 'UR', count: 80 }],
        },
        incomingVacancies: null,
        incomingReviewedDetails: {
          category_wise_vacancies: [{ category: 'SC', count: 40 }],
        },
        overwriteScalars: true,
        allowVacancyOverwrite: false,
      }),
    /exceed/i,
  );
});

await test('Follow-up Bug 4: Mixed indexed/unindexed multi-post rows and invalid postIndex values rejected', () => {
  // Mixed indexed + unindexed row in 2-post bundle must be flagged, not silently dropped
  const mixedBundle = makeBaseBundle({
    researchDetails: {
      vacancyBreakdown: [
        { postIndex: 0, category: 'UR', count: 40 },
        { category: 'OBC', count: 27 },
      ],
    },
    posts: [
      { postName: 'Post A', vacancies: 67, applicationLastDate: '2026-12-31' },
      { postName: 'Post B', vacancies: 20, applicationLastDate: '2026-12-31' },
    ],
  });
  assert.throws(
    () => validatePost(mixedBundle, 0),
    (err: unknown) =>
      err instanceof ImportItemError &&
      err.errorCode === 'ambiguous_vacancy_breakdown',
  );

  // Invalid postIndex values (negative, fractional, out-of-range) rejected
  for (const badIndex of [-1, 0.5, 2]) {
    const badBundle = makeBaseBundle({
      researchDetails: {
        vacancyBreakdown: [{ postIndex: badIndex, category: 'UR', count: 10 }],
      },
      posts: [
        {
          postName: 'Post A',
          vacancies: 10,
          applicationLastDate: '2026-12-31',
        },
        {
          postName: 'Post B',
          vacancies: 10,
          applicationLastDate: '2026-12-31',
        },
      ],
    });
    assert.throws(
      () => validatePost(badBundle, 0),
      (err: unknown) =>
        err instanceof ImportItemError &&
        err.errorCode === 'invalid_vacancy_post_index',
      `Expected postIndex=${badIndex} to be rejected`,
    );
  }
});

await test('Targeted HTTP patch (targetSlug/targetPostId) preserves omitted categories while allowing intentional count updates', async () => {
  const { prepareMergedPostVacancies } =
    await import('../src/lib/vacancy-normalization.js');

  const existingReviewedDetails = {
    vacancies: 100,
    pay_level: 'Level-5',
    category_wise_vacancies: [
      { category: 'UR', count: 80 },
      { category: 'SC', count: 20 },
    ],
  };

  // Targeted patch (allowVacancyOverwrite=true as in applyPostPatchInTx for targetSlug)
  // sending only SC: 20 must preserve omitted UR: 80.
  const incomingRd = {
    pay_level: 'Level-6',
    category_wise_vacancies: [{ category: 'SC', count: 20 }],
  };
  const mergedRd = mergeReviewedDetails(
    existingReviewedDetails,
    incomingRd,
    true,
    { allowVacancyOverwrite: true },
  );
  const reconciled = prepareMergedPostVacancies({
    existingVacancies: 100,
    existingReviewedDetails,
    incomingVacancies: null,
    incomingReviewedDetails: incomingRd,
    mergedReviewedDetails: mergedRd,
    allowVacancyOverwrite: true,
  });

  assert.equal(reconciled.vacancies, 100);
  assert.equal(reconciled.reviewedDetails.pay_level, 'Level-6');
  assert.deepEqual(reconciled.reviewedDetails.category_wise_vacancies, [
    { category: 'UR', count: 80 },
    { category: 'SC', count: 20 },
  ]);

  // Intentional count correction via targeted patch updates SC while preserving UR
  const corrected = prepareMergedPostVacancies({
    existingVacancies: 100,
    existingReviewedDetails,
    incomingVacancies: null,
    incomingReviewedDetails: {
      category_wise_vacancies: [{ category: 'SC', count: 15 }],
    },
    allowVacancyOverwrite: true,
  });
  assert.deepEqual(corrected.reviewedDetails.category_wise_vacancies, [
    { category: 'UR', count: 80 },
    { category: 'SC', count: 15 },
  ]);

  // Post-merge total validation still rejects if corrected sum exceeds total (80 + 30 = 110 > 100)
  assert.throws(
    () =>
      prepareMergedPostVacancies({
        existingVacancies: 100,
        existingReviewedDetails,
        incomingVacancies: null,
        incomingReviewedDetails: {
          category_wise_vacancies: [{ category: 'SC', count: 30 }],
        },
        allowVacancyOverwrite: true,
      }),
    /exceed/i,
  );
});

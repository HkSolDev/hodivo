import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  matchPostWithinNotice,
  type ExistingNoticePost,
} from '../src/lib/post-identity-matcher.js';

test('1. verified post code matches exactly one existing post and keeps its ID', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_je_809',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      vacancies: 185,
      applicationLastDate: '2026-12-11',
    },
    {
      id: 'post_mts_810',
      postName: 'Multi-Tasking Staff',
      postCode: '810/26',
      vacancies: 1075,
      applicationLastDate: '2026-12-11',
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'Junior Engineer (Electrical) - Post Code 809/26',
      postCode: '809/26',
      vacancies: 185,
      applicationLastDate: '2026-12-11',
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'match',
    postId: 'post_je_809',
    postKey: 'code:809-26',
    reason: 'post_code',
  });
});

test('1b. conflicting code and title returns unresolved with both candidate IDs', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_je_elec',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
    {
      id: 'post_je_civil',
      postName: 'Junior Engineer (Civil)',
      postCode: null,
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'Junior Engineer (Civil)',
      postCode: '809/26',
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['post_je_elec', 'post_je_civil'],
    reason: 'conflicting_code_and_title',
  });
});

test('2. incoming post gains a code and links to the single exact qualifier-preserving title', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_je_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
      vacancies: 185,
      applicationLastDate: '2026-12-11',
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      vacancies: 185,
      applicationLastDate: '2026-12-11',
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'match',
    postId: 'post_je_1',
    postKey: 'code:809-26',
    assignPostCode: '809-26',
    reason: 'post_code_upgraded_on_title',
  });
});

test('2b. reverse order: code-less incoming update matches exact title without wiping postCode', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_je_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      vacancies: 185,
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
      vacancies: 185,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'match',
    postId: 'post_je_1',
    postKey: 'code:809-26',
    reason: 'exact_title',
  });
});

test('3. distinct qualified posts with official notice separate-row evidence stay distinct even with identical numbers', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_gm_chem',
      postName: 'General Manager (Chemical)',
      postCode: null,
      vacancies: 1,
      minAge: 21,
      maxAge: 55,
      applicationLastDate: '2026-12-14',
      officialNoticeEvidence: { distinctPostRef: 'advt-table-row-1' },
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'General Manager (Electronic Manufacturing)',
      postCode: null,
      vacancies: 1,
      minAge: 21,
      maxAge: 55,
      applicationLastDate: '2026-12-14',
      officialNoticeEvidence: { distinctPostRef: 'advt-table-row-2' },
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'distinct',
    postKey: 'title:general-manager-electronic-manufacturing',
    reason: 'verified_distinct_sibling',
  });
});

test('4a. conflicting post code on the same title returns unresolved', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_je_809',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'Junior Engineer (Electrical)',
      postCode: '811/26',
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['post_je_809'],
    reason: 'conflicting_post_code',
  });
});

test('4b. multiple matching candidates return unresolved for the automated verifier', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_je_a',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
    {
      id: 'post_je_b',
      postName: 'Junior Engineer (Electrical)',
      postCode: '812/26',
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['post_je_a', 'post_je_b'],
    reason: 'multiple_title_matches',
  });
});

test('4c. Management Trainee (MT) vs Management Trainee (Banking Operations) returns unresolved even without numeric fields', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_mt_1',
      postName: 'Management Trainee (MT)',
      postCode: null,
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'Management Trainee (Banking Operations)',
      postCode: null,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['post_mt_1'],
    reason: 'ambiguous_candidate_match',
  });
});

test('4d. Electronic Manufacturing vs Electronics Manufacturing without official separate-post evidence returns unresolved', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_gm_em',
      postName: 'General Manager (Electronic Manufacturing)',
      postCode: null,
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'General Manager (Electronics Manufacturing)',
      postCode: null,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['post_gm_em'],
    reason: 'ambiguous_candidate_match',
  });
});

test('4e. identical titles with verified separate official row refs return unresolved while title-only keys would collide', () => {
  const existing: ExistingNoticePost[] = [
    {
      id: 'post_gm_chem_1',
      postName: 'General Manager (Chemical)',
      postCode: null,
      officialNoticeEvidence: { distinctPostRef: 'advt-table-row-1' },
    },
  ];

  const result = matchPostWithinNotice(
    {
      postName: 'General Manager (Chemical)',
      postCode: null,
      officialNoticeEvidence: { distinctPostRef: 'advt-table-row-2' },
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['post_gm_chem_1'],
    reason: 'conflicting_distinct_ref_on_title',
  });
});

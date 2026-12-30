import assert from 'node:assert/strict';
import test from 'node:test';
import { mockTestSetSeoTitle } from '../components/mock-tests/mock-test-data.ts';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts.ts';
import type { ClientMockTestSet } from '../src/lib/mock-tests.ts';
import { noExamRows } from './no-exam-rows.js';

function makeSet(
  overrides: Partial<ClientMockTestSet> = {},
): ClientMockTestSet {
  return {
    examKey: 'ssc-cgl',
    examName: 'SSC CGL',
    setSlug: '2022-tier-2-paper-1-2023-03-02',
    kind: 'source-paper',
    title: 'SSC CGL 2022 Tier-II Paper 1 · 02 Mar 2023 (139 questions)',
    seoTitle: null,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    examCycleYear: 2022,
    sittingDate: '2023-03-02',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
    previewNote: 'Timed paper',
    questionCount: 139,
    questions: [],
    isTimed: true,
    ...overrides,
  };
}

test('mockTestSetSeoTitle uses stored seoTitle when present', () => {
  const title = mockTestSetSeoTitle(
    makeSet({
      seoTitle: 'SSC CGL 2022 Tier-2 Mock Test (02 Mar 2023) – 139 Qs',
    }),
  );
  assert.equal(title, 'SSC CGL 2022 Tier-2 Mock Test (02 Mar 2023) – 139 Qs');
});

test('mockTestSetSeoTitle avoids duplicating examName and question count in fallback titles', () => {
  const cgl = mockTestSetSeoTitle(makeSet());
  assert.doesNotMatch(cgl, /139 questions/i);
  assert.equal(cgl.match(/SSC CGL/g)?.length, 1);
  assert.ok(
    cgl.length <= 60,
    `Expected <= 60 chars, got ${cgl.length}: ${cgl}`,
  );

  const sscGd = mockTestSetSeoTitle(
    makeSet({
      examKey: 'ssc-gd',
      examName: 'SSC GD Constable',
      setSlug: '2025-cbt-paper-1-2025-02-07-shift-1',
      title: 'SSC GD 2025 CBT Paper 1 · 07 Feb 2025 Shift 1 (75 questions)',
      questionCount: 75,
    }),
  );
  assert.doesNotMatch(sscGd, /Ssc Gd/);
  assert.doesNotMatch(sscGd, /75 questions/i);
  assert.equal(sscGd.match(/SSC GD/g)?.length, 1);
  assert.ok(
    sscGd.length <= 60,
    `Expected <= 60 chars, got ${sscGd.length}: ${sscGd}`,
  );
});

test('createMockTestDbAttemptStore resolves proper SSC GD Constable metadata instead of Ssc Gd', async () => {
  const fakeDb = {
    mockTestExam: noExamRows,
    mockTestSet: {
      findMany: async () => [
        {
          id: 'ssc-gd:2025-cbt-paper-1-2025-02-07-shift-1',
          examKey: 'ssc-gd',
          setSlug: '2025-cbt-paper-1-2025-02-07-shift-1',
          title: 'SSC GD 2025 CBT Paper 1 · 07 Feb 2025 Shift 1 (75 questions)',
          seoTitle: null,
          questionIds: ['q1'],
          ruleVersionId: 'r1',
          isCountOnly: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    },
    mockQuestion: {
      findMany: async () => [{ id: 'q1' }],
    },
  };

  const store = createMockTestDbAttemptStore(fakeDb as never);
  const catalogue = await store.getCatalogue();
  assert.equal(catalogue.length, 1);
  assert.equal(catalogue[0]?.examKey, 'ssc-gd');
  assert.equal(catalogue[0]?.examName, 'SSC GD Constable');
  assert.equal(catalogue[0]?.groupLabel, 'SSC');
  assert.equal(catalogue[0]?.stageLabel, 'CBT');
  assert.equal(catalogue[0]?.latestCycleYear, 2025);
});

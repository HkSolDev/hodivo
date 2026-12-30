import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fitPracticeSetup,
  parsePracticeSetup,
  practicePace,
  practiceSetupOf,
  pickPracticeQuestions,
  practiceDurationSeconds,
} from '../src/lib/mock-practice';
import { defaultMockTestRuleRegistry } from '../src/lib/mock-test-rules';
import {
  loadVerifiedRulesFromDisk,
  validateCuratedPaperImportPayload,
} from '../src/lib/mock-test-importer';

const setup = { sections: ['math'], count: 'all', time: 'none' };
const questions = ['a', 'b', 'c', 'd'].map((id) => ({ id, sectionId: 'math' }));

test('practice accepts only section slugs, whole counts or all and valid time choices', () => {
  for (const count of [1, 10, 25, 50, 'all']) {
    for (const time of ['none', 'pace', 1, 240]) {
      const input = { ...setup, count, time };
      assert.deepEqual(parsePracticeSetup(input), input);
    }
  }
  for (const bad of [
    undefined,
    null,
    {},
    [],
    { ...setup, questionIds: [] },
    ...[[], [''], ['math', 'math'], [1], [' math'], 'math'].map((sections) => ({
      ...setup,
      sections,
    })),
    ...[0, -1, '10', 1.2, null, false].map((count) => ({ ...setup, count })),
    ...[0, 241, 1.5, '10', null, false].map((time) => ({ ...setup, time })),
  ])
    assert.throws(() => parsePracticeSetup(bad));
});

test('sample without replacement, unseen first and random within both groups', () => {
  const seen = new Set(['a', 'd']);
  const picked = pickPracticeQuestions(
    questions,
    parsePracticeSetup(setup),
    seen,
    () => 0,
  );
  assert.deepEqual(
    picked
      .slice(0, 2)
      .map((q) => q.id)
      .sort(),
    ['b', 'c'],
  );
  assert.deepEqual(
    picked
      .slice(2)
      .map((q) => q.id)
      .sort(),
    ['a', 'd'],
  );
  assert.notDeepEqual(
    picked,
    pickPracticeQuestions(
      questions,
      parsePracticeSetup(setup),
      seen,
      () => 0.99,
    ),
  );
  for (const invalid of [{ count: 5 }, { sections: ['math', 'missing'] }]) {
    assert.throws(() =>
      pickPracticeQuestions(
        questions,
        parsePracticeSetup({ ...setup, ...invalid }),
        seen,
      ),
    );
  }
  assert.throws(() =>
    pickPracticeQuestions([], parsePracticeSetup(setup), seen),
  );
});

test('pace uses verified source totals, rounds once and ignores section quotas', () => {
  const totals: Record<string, number> = {
    'ssc-cgl': 150,
    'gate-ee': 65,
    'gate-ee-2021-v1': 64,
    'gate-ee-2022-v1': 63,
    'gate-ee-2023-v1': 64,
    'gate-ee-2024-v1': 63,
    'gate-ee-2025-v1': 64,
    'gate-ee-2026-v1': 64,
    'upsc-epfo': 120,
    'rrb-ntpc-graduate': 100,
    'rrb-ntpc-graduate-cbt-2-2025-v1': 120,
    'upsc-cse': 100,
    'upsc-ese-ee': 150,
  };
  for (const rule of loadVerifiedRulesFromDisk()) {
    assert.equal(rule.totalQuestions, totals[rule.id] ?? totals[rule.examKey]);
  }
  const epfo = defaultMockTestRuleRegistry.latestVerified('upsc-epfo');
  assert.ok(epfo);
  assert.equal(practiceDurationSeconds('pace', 10, practicePace(epfo)), 600);
  assert.equal(
    practiceDurationSeconds(
      'pace',
      10,
      practicePace(defaultMockTestRuleRegistry.latestVerified('gate-ee')),
    ),
    1662,
  );
  assert.equal(practiceDurationSeconds('none', 1, null), null);
  assert.equal(practiceDurationSeconds(240, 1, null), 14400);
  for (const rule of [
    null,
    { ...epfo, totalQuestions: undefined },
    { ...epfo, verificationStatus: 'pending' as const },
  ]) {
    assert.throws(() => practiceDurationSeconds('pace', 1, practicePace(rule)));
  }
});

test('practice is reserved for saved practice sessions', () => {
  assert.throws(
    () =>
      validateCuratedPaperImportPayload({
        paper: {
          exam: { examKey: 'example' },
          sourcePaper: {
            sourcePaperId: 's',
            setSlug: 'practice',
            title: 'Example',
          },
          questionIds: ['q'],
          questions: [{}],
        },
      }),
    /reserved|setSlug/,
  );
});

test('an oversized section list is rejected before any read', () => {
  const sections = Array.from({ length: 51 }, (_, i) => `s${i}`);
  assert.throws(() =>
    parsePracticeSetup({ sections, count: 10, time: 'none' }),
  );
});

test('a saved session gives back its own choices', () => {
  const taken = [
    { sectionId: 'math' },
    { sectionId: 'english' },
    { sectionId: 'math' },
  ];
  const of = (duration: number | null, pace: number | null) =>
    practiceSetupOf(taken, duration, pace);
  assert.deepEqual(of(null, 54), {
    sections: ['math', 'english'],
    count: 3,
    time: 'none',
  });
  assert.equal(of(162, 54).time, 'pace');
  assert.equal(of(300, 54).time, 5);
  assert.equal(of(162, null).time, 3);
});

test('choices are trimmed to what the bank and the exam still offer', () => {
  const sections = [{ sectionId: 'math', questionCount: 4 }];
  const stale = {
    sections: ['math'],
    count: 25,
    time: 'pace',
  } as const;
  const choice = { ...stale, sections: [...stale.sections] };
  assert.deepEqual(fitPracticeSetup(choice, sections, null), {
    sections: ['math'],
    count: 4,
    time: 'none',
  });
  assert.equal(fitPracticeSetup(choice, [], 60).count, 25);
  assert.equal(fitPracticeSetup(choice, [], 60).time, 'pace');
});

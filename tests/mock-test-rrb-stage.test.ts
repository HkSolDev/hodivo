import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceMarks } from '../src/lib/mock-practice-marks.js';
import { defaultMockTestRuleRegistry } from '../src/lib/mock-test-rules.js';
import type { StoredQuestionRecord } from '../src/lib/mock-tests.js';

const cbt1 = defaultMockTestRuleRegistry.getById(
  'rrb-ntpc-graduate-cbt-1-2025-v1',
)!;
const cbt2 = defaultMockTestRuleRegistry.getById(
  'rrb-ntpc-graduate-cbt-2-2025-v1',
)!;
const rows = (...rules: unknown[]) => rules.map((config) => ({ config }));

function question(stage: string): StoredQuestionRecord {
  return {
    id: `rrb-ntpc-grad-cen-06-2025-${stage}-s1-q1`,
    sourcePaperId: `rrb-ntpc-grad-cen-06-2025-${stage}-2026-07-10-s1`,
    sectionId: 'mathematics',
    topicId: null,
    language: 'en',
    prompt: 'Prompt',
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    correctOptionId: 'a',
    answerSource: 'derived',
    explanation: null,
  };
}

const ruleFor = (questions: StoredQuestionRecord[], ...rules: unknown[]) =>
  practiceMarks(questions, {}, rows(...rules))?.ruleVersionId ?? null;

test('each RRB stage is marked by its own rule, in either row order', () => {
  // The checked-in CBT-2 rule is still pending, so grading would not load it.
  const verified = { ...cbt2, verificationStatus: 'verified' };
  for (const order of [
    [cbt1, verified],
    [verified, cbt1],
  ]) {
    assert.equal(ruleFor([question('cbt2')], ...order), cbt2.id);
    assert.equal(ruleFor([question('cbt1')], ...order), cbt1.id);
  }
});

test('a CBT-2 paper is never marked with the CBT-1 rule', () => {
  assert.equal(ruleFor([question('cbt2')], cbt1), null);
  // A practice set mixing both stages still gets the shared +1 / -1/3.
  assert.equal(ruleFor([question('cbt1'), question('cbt2')], cbt1), cbt1.id);
});

test('the CBT-2 rule stays unverified until the official notice is read', () => {
  assert.equal(cbt2.verificationStatus, 'pending');
  assert.deepEqual(cbt2.coveredCycles, []);
  assert.equal(
    defaultMockTestRuleRegistry.latestVerified('rrb-ntpc-graduate')?.id,
    cbt1.id,
  );
});

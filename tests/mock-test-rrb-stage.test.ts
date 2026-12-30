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
  for (const order of [
    [cbt1, cbt2],
    [cbt2, cbt1],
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

test('CBT-2 practice shows marks with an exact one-third deduction', () => {
  assert.equal(cbt2.verificationStatus, 'verified');
  const first = question('cbt2');
  const second = { ...first, id: `${first.id}-2` };
  const marks = practiceMarks(
    [first, second],
    { [first.id]: 'a', [second.id]: 'b' },
    rows(cbt2),
  );
  assert.ok(marks);
  assert.equal(marks.marksBasis, 'practice');
  // In thirds of a mark: +3 for the right answer, -1 for the wrong one.
  assert.equal(marks.markingScale, 3);
  assert.equal(marks.overallMarksScaled, 2);
});

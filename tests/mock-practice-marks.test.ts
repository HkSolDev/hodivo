import assert from 'node:assert/strict';
import test from 'node:test';
import gateRule from '../content/mock-tests/rules/gate-ee-latest-v1.json';
import { practiceMarks } from '../src/lib/mock-practice-marks';
import type { StoredQuestionRecord } from '../src/lib/mock-tests';

const question = (
  number: number,
  sectionId: string,
  extra: Partial<StoredQuestionRecord> = {},
): StoredQuestionRecord => ({
  id: `q${number}`,
  sourcePaperId: 'p',
  sourceQuestionNumber: number,
  sectionId,
  sectionLabel: sectionId,
  topicId: 't',
  topicLabel: 't',
  language: 'en',
  prompt: 'p',
  options: [
    { id: 'a', text: 'a' },
    { id: 'b', text: 'b' },
  ],
  correctOptionId: 'a',
  explanation: '',
  answerSource: 'official_final',
  ...extra,
});
const rows = (...configs: object[]) => configs.map((config) => ({ config }));
const aptitude = question(1, 'general-aptitude');
const twoMarks = question(36, 'electrical-engineering');
const multi = question(30, 'electrical-engineering', {
  correctOptionId: null,
  correctOptionIds: ['a', 'b'],
});

test('each question type is marked by its own rule values', () => {
  const marks = practiceMarks(
    [aptitude, twoMarks, multi],
    { q1: 'b', q36: 'a', q30: ['a'] },
    rows(gateRule),
  );
  assert.ok(marks);
  assert.equal(marks.marksBasis, 'practice');
  // -1/3 for the 1-mark miss, +2 for the 2-mark hit, no penalty for multi-select.
  assert.equal(marks.overallMarksScaled, -1 + 6);
  assert.equal(marks.maxMarksScaled, 12);
});

test('the rule with the latest covered year wins', () => {
  const older = {
    ...gateRule,
    id: 'old',
    version: 'old',
    coveredCycles: [2020],
  };
  const newer = {
    ...gateRule,
    id: 'new',
    version: 'new',
    coveredCycles: [2026],
  };
  assert.equal(
    practiceMarks([aptitude], {}, rows(newer, older))?.ruleLabel,
    'new',
  );
});

test('qualifying sections still show marks in practice', () => {
  const qualifying = {
    ...gateRule,
    sections: gateRule.sections.map((s) => ({ ...s, qualifyingOnly: true })),
  };
  const marks = practiceMarks([aptitude], { q1: 'a' }, rows(qualifying));
  assert.equal(marks?.overallMarksScaled, 3);
  assert.equal(marks?.sectionScores[0].qualifyingStatus, null);
});

test('no marks when a section or question number does not fit the rule', () => {
  // Aptitude renumbered 56 would silently get the wrong 1 or 2 mark weight.
  for (const misfit of [
    question(56, 'general-aptitude'),
    question(3, 'electrical-engineering'),
    question(1, 'history'),
  ]) {
    assert.equal(practiceMarks([aptitude, misfit], {}, rows(gateRule)), null);
  }
  assert.equal(practiceMarks([aptitude], {}, []), null);
  assert.equal(practiceMarks([aptitude], {}, [{ config: null }]), null);
});

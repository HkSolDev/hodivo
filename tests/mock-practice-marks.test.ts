import assert from 'node:assert/strict';
import test from 'node:test';
import paper2023 from '../content/mock-tests/papers/gate-ee-2023.json';
import paper2024 from '../content/mock-tests/papers/gate-ee-2024.json';
import paper2025 from '../content/mock-tests/papers/gate-ee-2025.json';
import paper2026 from '../content/mock-tests/papers/gate-ee-2026.json';
import gate2024 from '../content/mock-tests/rules/gate-ee-2024-v1.json';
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

test('a renumbered source paper gets no weighted marks, even for a subset', () => {
  // These two sit inside the EE block, but their paper numbers EE from 1.
  const subset = [question(30, 'electrical-engineering')];
  const paper = [...subset, question(2, 'electrical-engineering')];
  assert.equal(practiceMarks(subset, {}, rows(gateRule), paper), null);
  assert.ok(practiceMarks(subset, {}, rows(gateRule), subset));
});

test('a broken rule row is skipped instead of blocking submit', () => {
  const gap = { ...gateRule, id: 'gap', questionWeightRanges: [] };
  const noCycles = { ...gateRule, id: 'bare', coveredCycles: undefined };
  assert.equal(practiceMarks([aptitude], {}, rows(gap)), null);
  assert.equal(
    practiceMarks([aptitude], {}, rows(noCycles, gap, gateRule))?.ruleLabel,
    gateRule.version,
  );
});

test('a newer version of the same year wins', () => {
  const one = { ...gateRule, id: 'one', version: '2025.1' };
  const two = { ...gateRule, id: 'two', version: '2025.2' };
  assert.equal(
    practiceMarks([aptitude], {}, rows(one, two))?.ruleLabel,
    '2025.2',
  );
});

test('only a mostly complete paper keeps qualifying sections apart', () => {
  const rule = {
    ...gateRule,
    questionWeightRanges: undefined,
    sections: gateRule.sections.map((s, i) => ({
      ...s,
      questionQuota: 2,
      qualifyingOnly: i === 0,
    })),
  };
  const marks = practiceMarks(
    [aptitude, twoMarks],
    { q1: 'a', q36: 'a' },
    rows(rule),
  );
  assert.equal(marks?.maxMarksScaled, 3);
  const bigger = {
    ...rule,
    sections: rule.sections.map((s) => ({ ...s, questionQuota: 4 })),
  };
  // One question from each section is practice, so both count.
  assert.equal(
    practiceMarks([aptitude, twoMarks], {}, rows(bigger))?.maxMarksScaled,
    6,
  );
});

test('listed GATE EE subjects count in the Electrical Engineering block', () => {
  const marks = practiceMarks(
    [
      question(1, 'general-aptitude'),
      question(11, 'engineering-mathematics'),
      question(36, 'power-systems'),
    ],
    { q1: 'a', q11: 'a', q36: 'a' },
    rows(gateRule),
  );
  assert.equal(marks?.overallMarksScaled, 3 + 3 + 6);
  assert.deepEqual(
    marks?.sectionScores.map((s) => s.sectionId),
    ['general-aptitude', 'engineering-mathematics', 'power-systems'],
  );
});

test('an unlisted or mislabeled section gets no marks', () => {
  for (const sectionId of ['history', 'power-system'])
    assert.equal(
      practiceMarks([question(11, sectionId)], {}, rows(gateRule)),
      null,
    );
  const otherExam = { ...gateRule, examKey: 'other' };
  assert.equal(
    practiceMarks([question(11, 'power-systems')], {}, rows(otherExam)),
    null,
  );
});

test('old GATE numbering (EE 1-55, GA 56-65) gets no marks', () => {
  const old = [
    question(1, 'engineering-mathematics'),
    question(55, 'power-systems'),
    question(56, 'general-aptitude'),
    question(65, 'general-aptitude'),
  ];
  assert.equal(practiceMarks(old, {}, rows(gateRule)), null);
  // A subset that happens to fit is still refused by its source paper.
  assert.equal(practiceMarks([old[1]!], {}, rows(gateRule), old), null);
});

// Below 100 because each paper omits questions the official key dropped.
test('GATE EE papers carry their practice marks', () => {
  for (const [paper, total] of [
    [paper2023, 98],
    [paper2024, 97],
    [paper2025, 98],
  ] as const) {
    const questions = paper.questions as unknown as StoredQuestionRecord[];
    const marks = practiceMarks(questions, {}, rows(gateRule));
    assert.equal(marks?.maxMarksScaled, total * gateRule.markingScale);
  }
});

test('GATE EE subject quotas preserve the aptitude and EE number blocks', () => {
  const rules = rows(gate2024);
  const questions = paper2024.questions as unknown as StoredQuestionRecord[];
  assert.equal(practiceMarks(questions, {}, rules)?.maxMarksScaled, 97 * 3);
  const old = paper2026.questions as unknown as StoredQuestionRecord[];
  assert.equal(practiceMarks([questions[0]!], {}, rules, old), null);
  assert.equal(practiceMarks([question(66, 'power-systems')], {}, rules), null);
  assert.equal(practiceMarks([question(11, 'history')], {}, rules), null);
});

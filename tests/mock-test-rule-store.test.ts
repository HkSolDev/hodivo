import assert from 'node:assert/strict';
import test from 'node:test';
import { loadVerifiedRulesFromDisk } from '../src/lib/mock-test-importer';
import { assertStorableRule } from '../src/lib/mock-test-rule-store';

const rules = loadVerifiedRulesFromDisk();
const gate = rules.find((r) => r.examKey === 'gate-ee')!;
const section = {
  sectionId: 'general-aptitude',
  questionQuota: 1,
  durationSeconds: null,
};
const group = { groupId: 'g', durationSeconds: 60, sectionIds: ['a'] };
const byId = (questionWeights: object) => ({
  questionWeightRanges: undefined,
  questionWeights,
});

test('every rule file can be stored', () => {
  for (const rule of rules) assertStorableRule(rule);
});

test('a rule without number ranges may leave every section open', () => {
  assertStorableRule({
    ...gate,
    questionWeightRanges: undefined,
    sections: [{ ...section, questionQuota: 0 }],
  });
});

test('a rule that could not mark a paper is refused', () => {
  const bad: Record<string, unknown>[] = [
    { id: ' ' },
    { examKey: '' },
    { version: ' ' },
    { coveredCycles: [] },
    { coveredCycles: [0] },
    { coveredCycles: [2020.5] },
    { sections: [] },
    { sections: [{ ...section, sectionId: ' ' }] },
    { sections: [{ ...section, questionQuota: 0 }] },
    { sections: [{ ...section, questionQuota: -1 }] },
    { sections: [{ ...section, durationSeconds: 0 }] },
    { sections: [{ ...section, qualifyingThresholdScaled: Infinity }] },
    { timedGroups: [{ ...group, groupId: '' }] },
    { timedGroups: [{ ...group, durationSeconds: 0 }] },
    { timedGroups: [{ ...group, sectionIds: [' '] }] },
    { markingScale: 0 },
    { correctAwardScaled: Infinity },
    { incorrectPenaltyScaled: -1 },
    { blankAwardScaled: undefined },
    { natIncorrectPenaltyScaled: '1' },
    { totalQuestions: 0 },
    { overallDurationSeconds: 0 },
    { questionWeightRanges: [] },
    byId({}),
    byId({ '': 1 }),
    byId({ q1: 0 }),
    // Number ranges: one empty section block leaves its questions unmarkable.
    { sections: [section, { ...section, sectionId: 'b', questionQuota: 0 }] },
    // Neither a section quota nor a paper size.
    {
      ...byId({ q1: 1 }),
      sections: [{ ...section, questionQuota: 0 }],
      totalQuestions: undefined,
    },
    { timedGroups: [{ ...group, sectionIds: undefined }] },
    { timedGroups: [{ ...group, sectionIds: [] }] },
    { timedGroups: [{ ...group, sectionIds: 'a' }] },
    { timedGroups: [{ ...group, sectionIds: [1] }] },
  ];
  for (const change of bad)
    assert.throws(
      () => assertStorableRule({ ...gate, ...change }),
      { name: 'MockTestImportValidationError' },
      Object.entries(change).join(),
    );
});

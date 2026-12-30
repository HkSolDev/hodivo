import { parseExamRule } from './mock-test-store/rules.js';
import {
  scoreQuestionsWithRule,
  type ExamRuleVersion,
} from './mock-test-rules.js';
import type { MockTestAnswer, StoredQuestionRecord } from './mock-tests.js';

const latestCycle = (rule: ExamRuleVersion) =>
  Math.max(0, ...rule.coveredCycles);

function fitsRule(
  questions: readonly StoredQuestionRecord[],
  rule: ExamRuleVersion,
): boolean {
  // Weights can depend on the question number, so each section must keep its
  // official number block; a renumbered copy would get wrong marks.
  const blocks = new Map<string, [number, number]>();
  let next = 1;
  for (const section of rule.sections) {
    blocks.set(section.sectionId, [next, next + section.questionQuota - 1]);
    next += section.questionQuota;
  }
  return questions.every((question) => {
    const block = blocks.get(question.sectionId);
    if (!block) return false;
    if (rule.questionWeights) return question.id in rule.questionWeights;
    if (!rule.questionWeightRanges) return true;
    const number = question.sourceQuestionNumber ?? 0;
    return number >= block[0] && number <= block[1];
  });
}

/** Marks for practice and unbound papers, from the latest rule that fits. */
export function practiceMarks(
  questions: readonly StoredQuestionRecord[],
  answers: Readonly<Record<string, MockTestAnswer | undefined>>,
  rows: readonly { config: unknown }[],
) {
  const rule = rows
    .map(parseExamRule)
    .filter((item): item is ExamRuleVersion => item !== null)
    .sort((a, b) => latestCycle(b) - latestCycle(a))
    .find((item) => fitsRule(questions, item));
  if (!rule) return null;
  // Cut-offs apply to a whole section, never to a hand-picked set of questions.
  const sections = rule.sections.map((section) => ({
    ...section,
    qualifyingOnly: false,
    qualifyingThresholdScaled: null,
  }));
  return {
    ...scoreQuestionsWithRule(questions, answers, { ...rule, sections }),
    marksBasis: 'practice' as const,
  };
}

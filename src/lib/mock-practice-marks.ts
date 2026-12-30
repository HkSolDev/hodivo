import { parseExamRule } from './mock-test-store/rules.js';
import {
  scoreQuestionsWithRule,
  type ExamRuleVersion,
} from './mock-test-rules.js';
import {
  MockTestValidationError,
  type MockTestAnswer,
  type StoredQuestionRecord,
} from './mock-tests.js';

const latestCycle = (rule: ExamRuleVersion) =>
  Math.max(
    0,
    ...(Array.isArray(rule.coveredCycles)
      ? (rule.coveredCycles as number[])
      : []),
  );

const newestFirst = (a: ExamRuleVersion, b: ExamRuleVersion) =>
  latestCycle(b) - latestCycle(a) ||
  String(b.version).localeCompare(String(a.version), 'en', { numeric: true });

type NumberedQuestion = Pick<StoredQuestionRecord, 'id' | 'sectionId'> & {
  readonly sourceQuestionNumber?: number;
};

// A number-weighted rule names only the broad blocks (GATE: aptitude and the
// discipline), while questions carry their subject. Unnamed subjects belong to
// the largest block; the number check below still applies to them.
function ruleSectionId(rule: ExamRuleVersion, sectionId: string): string {
  if (
    !rule.questionWeightRanges ||
    rule.sections.some((section) => section.sectionId === sectionId)
  )
    return sectionId;
  const [largest] = [...rule.sections].sort(
    (a, b) => b.questionQuota - a.questionQuota,
  );
  return largest?.sectionId ?? sectionId;
}

function fitsRule(
  questions: readonly NumberedQuestion[],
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
    const block = blocks.get(ruleSectionId(rule, question.sectionId));
    if (!block) return false;
    if (rule.questionWeights) return question.id in rule.questionWeights;
    if (!rule.questionWeightRanges) return true;
    const number = question.sourceQuestionNumber ?? 0;
    return number >= block[0] && number <= block[1];
  });
}

/**
 * Marks for practice and unbound papers, from the newest rule that fits.
 * `paperQuestions` holds every question of the source papers: a subset alone
 * cannot show that a paper was renumbered.
 */
export function practiceMarks(
  questions: readonly StoredQuestionRecord[],
  answers: Readonly<Record<string, MockTestAnswer | undefined>>,
  rows: readonly { config: unknown }[],
  paperQuestions: readonly NumberedQuestion[] = questions,
) {
  const candidates = rows
    .map(parseExamRule)
    .filter((item): item is ExamRuleVersion => item !== null)
    .sort(newestFirst);
  for (const rule of candidates) {
    if (!fitsRule(questions, rule) || !fitsRule(paperQuestions, rule)) continue;
    // A section cut-off only means something for a whole paper. Stored papers
    // miss a few questions, so half of every section counts as whole.
    const wholePaper = rule.sections.every(
      (section) =>
        questions.filter(
          (q) => ruleSectionId(rule, q.sectionId) === section.sectionId,
        ).length >=
        section.questionQuota / 2,
    );
    const sections = wholePaper
      ? rule.sections
      : rule.sections.map((section) => ({
          ...section,
          qualifyingOnly: false,
          qualifyingThresholdScaled: null,
        }));
    try {
      return {
        ...scoreQuestionsWithRule(questions, answers, { ...rule, sections }),
        marksBasis: 'practice' as const,
      };
    } catch (error) {
      // A badly written rule must never block submitting an attempt.
      if (!(error instanceof MockTestValidationError)) throw error;
    }
  }
  return null;
}

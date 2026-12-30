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

// RRB stages share section ids, so only the paper id ("...-cbt2-...") tells
// them apart.
const stageOf = (question: { readonly sourcePaperId: string }) => {
  const number = /-cbt-?(\d)(?=-|$)/i.exec(question.sourcePaperId)?.[1];
  return number ? `cbt-${number}` : null;
};

// An RRB paper id that names no stage could be either one, so no rule applies.
const needsStage = (rule: ExamRuleVersion) => rule.examKey.startsWith('rrb-');

/** A rule may time and score a paper only if verified and of its stage. */
export function ruleCoversPaper(
  rule: ExamRuleVersion,
  questions: readonly { readonly sourcePaperId: string }[],
): boolean {
  return (
    rule.verificationStatus === 'verified' &&
    questions.every((question) => {
      const stage = stageOf(question);
      return stage ? rule.stageId === stage : !needsStage(rule);
    })
  );
}

/** A set's stored rule, when it covers the set's questions. */
export function coveringRule(
  row: { config: unknown } | null | undefined,
  questions: readonly { readonly sourcePaperId: string }[],
): ExamRuleVersion | null {
  const rule = parseExamRule(row);
  return rule && ruleCoversPaper(rule, questions) ? rule : null;
}

const marking = (rule: ExamRuleVersion) =>
  [
    rule.markingScale,
    rule.correctAwardScaled,
    rule.incorrectPenaltyScaled,
    rule.blankAwardScaled,
  ].join();

// Every stage in the set needs its own verified rule. A mixed set is marked
// only when those rules mark alike.
function rulesForStages(
  rules: readonly ExamRuleVersion[],
  questions: readonly StoredQuestionRecord[],
): readonly ExamRuleVersion[] {
  const verified = rules.filter((r) => r.verificationStatus === 'verified');
  const stages = questions.map(stageOf);
  if (verified.some(needsStage) && stages.includes(null)) return [];
  const perStage = [...new Set(stages.filter(Boolean))].map((stage) =>
    verified.filter((rule) => rule.stageId === stage),
  );
  const [first] = perStage;
  if (!first) return verified;
  return perStage.every(
    ([rule]) => rule && first[0] && marking(rule) === marking(first[0]),
  )
    ? first
    : [];
}

type NumberedQuestion = Pick<StoredQuestionRecord, 'id' | 'sectionId'> & {
  readonly sourceQuestionNumber?: number;
};

// Questions carry a subject, but some rules name only the broad blocks. Listed
// per exam, so an unknown or mislabeled section still gets no marks. In code
// because stored rule rows are immutable.
const BLOCK_SUBJECTS: Record<
  string,
  { block: string; subjects: readonly string[] }
> = {
  'gate-ee': {
    block: 'electrical-engineering',
    subjects: [
      'analog-electronics',
      'control-systems',
      'digital-electronics',
      'electric-circuits',
      'electrical-and-electronic-measurements',
      'electrical-machines',
      'electromagnetic-theory',
      'engineering-mathematics',
      'power-electronics',
      'power-systems',
      'signals-and-systems',
    ],
  },
};

function ruleSectionId(rule: ExamRuleVersion, sectionId: string): string {
  const group = BLOCK_SUBJECTS[rule.examKey];
  return group?.subjects.includes(sectionId) ? group.block : sectionId;
}

function fitsRule(
  questions: readonly NumberedQuestion[],
  rule: ExamRuleVersion,
): boolean {
  // Weights can depend on the question number, so each section must keep its
  // official number block; a renumbered copy would get wrong marks. A shift
  // that stays inside one block cannot be detected here.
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
  for (const rule of rulesForStages(candidates, questions)) {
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

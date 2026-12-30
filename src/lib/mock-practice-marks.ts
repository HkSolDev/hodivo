import {
  needsStage,
  newestFirst,
  parseExamRule,
  stageOf,
} from './mock-test-store/rules.js';
import {
  defaultMockTestRuleRegistry,
  scoreQuestionsWithRule,
  type ExamRuleVersion,
} from './mock-test-rules.js';
import {
  MockTestValidationError,
  type MockTestAnswer,
  type StoredQuestionRecord,
} from './mock-tests.js';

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
// per exam, so an unknown or mislabeled section still gets no marks. Not in the
// rule because stored rule rows are immutable: MockTestExam.blockSubjects wins,
// and this is the fallback for an exam without it.
export interface BlockSubjects {
  block: string;
  subjects: readonly string[];
}

const BLOCK_SUBJECTS: Record<string, BlockSubjects> = {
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

function ruleSectionId(
  rule: ExamRuleVersion,
  sectionId: string,
  blocks: BlockSubjects | null | undefined,
): string {
  const group = blocks ?? BLOCK_SUBJECTS[rule.examKey];
  return group?.subjects.includes(sectionId) ? group.block : sectionId;
}

function fitsRule(
  questions: readonly NumberedQuestion[],
  rule: ExamRuleVersion,
  blockSubjects: BlockSubjects | null | undefined,
): boolean {
  // Weights can depend on the question number, so each section must keep its
  // official number block; a renumbered copy would get wrong marks. A shift
  // that stays inside one block cannot be detected here.
  // GATE EE subjects interleave. Dropped questions reduce quotas but never
  // move the official aptitude (1–10) and engineering (11–65) boundaries.
  const numbering =
    rule.examKey === 'gate-ee' && rule.questionWeightRanges
      ? (defaultMockTestRuleRegistry.getById('gate-ee-latest-v1') ?? rule)
      : rule;
  const blocks = new Map<string, [number, number]>();
  let next = 1;
  for (const section of numbering.sections) {
    blocks.set(section.sectionId, [next, next + section.questionQuota - 1]);
    next += section.questionQuota;
  }
  return questions.every((question) => {
    const block = blocks.get(
      ruleSectionId(rule, question.sectionId, blockSubjects),
    );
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
  blockSubjects?: BlockSubjects | null,
) {
  const candidates = rows
    .map(parseExamRule)
    .filter((item): item is ExamRuleVersion => item !== null)
    .sort(newestFirst);
  for (const rule of rulesForStages(candidates, questions)) {
    if (
      !fitsRule(questions, rule, blockSubjects) ||
      !fitsRule(paperQuestions, rule, blockSubjects)
    )
      continue;
    // A section cut-off only means something for a whole paper. Stored papers
    // miss a few questions, so half of every section counts as whole.
    const wholePaper = rule.sections.every(
      (section) =>
        questions.filter(
          (q) =>
            ruleSectionId(rule, q.sectionId, blockSubjects) ===
            section.sectionId,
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

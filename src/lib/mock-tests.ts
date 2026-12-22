import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractOptionalDiagramFields } from './mock-test-diagrams.js';

export type VerificationStatus = 'pending' | 'verified';
export type AnswerSource =
  'derived' | 'official_provisional' | 'official_final';
export type MockQuestionStatus = 'correct' | 'incorrect' | 'skipped';
export type PracticeSetKind = 'source-paper' | 'section' | 'topic';

export interface MockQuestionOption {
  readonly id: string;
  readonly text: string;
  readonly diagramUrl?: string | null;
  readonly diagramSvg?: string | null;
  readonly diagramAlt?: string | null;
}

export interface StoredExamCatalogueRecord {
  readonly groupId: string;
  readonly groupLabel: string;
  readonly examKey: string;
  readonly examName: string;
  readonly examFullName: string;
}

export interface StoredSourcePaperRecord {
  readonly id: string;
  readonly setSlug?: string;
  readonly examKey: string;
  readonly examCycleYear: number;
  readonly stageId: string;
  readonly stageLabel: string;
  readonly paperTypeId: string;
  readonly paperTypeLabel: string;
  readonly title: string;
  readonly sittingDate: string | null;
  readonly shift: string | null;
  readonly language: string;
  readonly verificationStatus: VerificationStatus;
  readonly examPaperId: string | null;
  readonly questionPaperRef?: string | null;
  readonly answerKeyRef?: string | null;
}

export type AnswerMatchMode = 'exact' | 'any';
export type MockQuestionType = 'single-choice' | 'multi-select' | 'nat';

export const NAT_TOLERANCE = 1e-9;
export const NAT_MAX_LENGTH = 32;
export const NAT_DECIMAL_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

export function isNatQuestion(q: { questionType?: string | null }): boolean {
  return q.questionType === 'nat';
}

export function isOrMatchQuestion(q: {
  questionType?: string | null;
  answerMatchMode?: string | null;
  correctOptionIds?: readonly string[] | null;
}): boolean {
  if (q.questionType === 'nat') return false;
  return q.answerMatchMode === 'any' && Boolean(q.correctOptionIds?.length);
}

export function isMultiSelectQuestion(q: {
  questionType?: string | null;
  answerMatchMode?: string | null;
  correctOptionIds?: readonly string[] | null;
}): boolean {
  if (q.questionType === 'nat') return false;
  return Boolean(q.correctOptionIds?.length) && q.answerMatchMode !== 'any';
}

export function resolveQuestionType(q: {
  questionType?: string | null;
  answerMatchMode?: string | null;
  correctOptionIds?: readonly string[] | null;
}): MockQuestionType {
  if (q.questionType === 'nat') return 'nat';
  if (isMultiSelectQuestion(q)) return 'multi-select';
  if (q.questionType === 'multi-select') return 'multi-select';
  return 'single-choice';
}

export function normalizeNatInput(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function parseNatAnswer(value: string): number | null {
  const trimmed = normalizeNatInput(value);
  if (trimmed === null) return null;
  if (trimmed.length > NAT_MAX_LENGTH) return null;
  if (!NAT_DECIMAL_PATTERN.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isNatAnswerInRange(
  parsed: number,
  natMin: number,
  natMax: number,
): boolean {
  if (
    !Number.isFinite(parsed) ||
    !Number.isFinite(natMin) ||
    !Number.isFinite(natMax) ||
    natMin > natMax
  ) {
    return false;
  }
  return parsed >= natMin - NAT_TOLERANCE && parsed <= natMax + NAT_TOLERANCE;
}

export interface StoredQuestionRecord {
  readonly id: string;
  readonly sourcePaperId: string;
  readonly sourceQuestionNumber: number;
  readonly officialQuestionId: string | null;
  readonly language: string;
  readonly questionType: MockQuestionType;
  readonly sectionId: string;
  readonly topicId: string | null;
  readonly prompt: string;
  readonly diagramUrl?: string | null;
  readonly diagramSvg?: string | null;
  readonly diagramAlt?: string | null;
  readonly options: readonly MockQuestionOption[];
  readonly correctOptionId: string;
  readonly correctOptionIds?: readonly string[];
  readonly answerMatchMode?: AnswerMatchMode;
  readonly natMin?: number | null;
  readonly natMax?: number | null;
  readonly answerSource: AnswerSource;
  readonly explanation?: string;
  readonly passageRef?: string | null;
  readonly diagramRef?: string | null;
  readonly translationGroupId?: string | null;
}

export interface StoredMockTestFixture {
  readonly exam: StoredExamCatalogueRecord;
  readonly sourcePaper: StoredSourcePaperRecord;
  readonly questions: readonly StoredQuestionRecord[];
}

export interface MockTestExamCatalogueItem {
  readonly groupId: string;
  readonly groupLabel: string;
  readonly examKey: string;
  readonly examName: string;
  readonly examFullName: string;
  readonly stageLabel: string;
  readonly paperTypeLabel: string;
  readonly latestCycleYear: number;
  readonly questionCount: number;
  readonly setCount: number;
  readonly verificationStatus: VerificationStatus;
  readonly isTimed?: boolean;
}

export interface MockTestSectionSummary {
  readonly sectionId: string;
  readonly label: string;
  readonly setSlug: string;
  readonly questionCount: number;
}

export interface MockTestTopicSummary {
  readonly sectionId: string;
  readonly sectionLabel: string;
  readonly topicId: string;
  readonly label: string;
  readonly setSlug: string;
  readonly questionCount: number;
}

export interface MockTestSourcePaperSummary {
  readonly id: string;
  readonly setSlug: string;
  readonly title: string;
  readonly seoTitle?: string | null;
  readonly examCycleYear: number;
  readonly stageLabel: string;
  readonly paperTypeLabel: string;
  readonly sittingDate: string | null;
  readonly shift: string | null;
  readonly verificationStatus: VerificationStatus;
  readonly questionCount: number;
  readonly isTimed?: boolean;
  readonly durationSeconds?: number | null;
  readonly ruleLabel?: string | null;
  readonly markingLabel?: string | null;
}

export interface MockTestExamPageData {
  readonly exam: StoredExamCatalogueRecord;
  readonly sourcePapers: readonly MockTestSourcePaperSummary[];
  readonly sections: readonly MockTestSectionSummary[];
  readonly topics: readonly MockTestTopicSummary[];
  readonly totalQuestions: number;
}

export type MockTestAnswer = string | string[] | null;

export interface ClientMockQuestion {
  readonly allowsMultiple?: boolean;
  readonly questionType?: MockQuestionType;
  readonly id: string;
  readonly sourcePaperId: string;
  readonly sourceQuestionNumber: number;
  readonly sectionId: string;
  readonly sectionLabel: string;
  readonly topicId: string | null;
  readonly topicLabel: string;
  readonly prompt: string;
  readonly diagramUrl?: string | null;
  readonly diagramSvg?: string | null;
  readonly diagramAlt?: string | null;
  readonly options: readonly MockQuestionOption[];
}

export interface ClientMockTestSet {
  readonly examKey: string;
  readonly examName: string;
  readonly setSlug: string;
  readonly kind: PracticeSetKind;
  readonly title: string;
  readonly seoTitle?: string | null;
  readonly stageLabel: string;
  readonly paperTypeLabel: string;
  readonly examCycleYear: number;
  readonly sittingDate: string | null;
  readonly shift: string | null;
  readonly verificationStatus: VerificationStatus;
  readonly previewNote: string;
  readonly questionCount: number;
  readonly questions: readonly ClientMockQuestion[];
  readonly isTimed?: boolean;
  readonly ruleVersionId?: string | null;
  readonly ruleLabel?: string | null;
  readonly markingLabel?: string | null;
  readonly overallDurationSeconds?: number | null;
  readonly timedGroups?: readonly {
    readonly groupId: string;
    readonly label: string;
    readonly order: number;
    readonly durationSeconds: number;
    readonly sectionIds: readonly string[];
  }[];
}

export interface MockQuestionReview {
  readonly marksScaled?: number;
  readonly questionType?: MockQuestionType;
  readonly id: string;
  readonly sourceQuestionNumber: number;
  readonly sectionId: string;
  readonly sectionLabel: string;
  readonly topicId: string | null;
  readonly topicLabel: string;
  readonly selectedOptionId: string | null;
  readonly selectedOptionIds?: readonly string[];
  readonly acceptedOptionIds?: readonly string[];
  readonly answerMatchMode?: AnswerMatchMode;
  readonly submittedText?: string | null;
  readonly natRange?: { readonly min: number; readonly max: number };
  readonly derivedAnswerOptionId: string;
  readonly answerSource: AnswerSource;
  readonly explanation: string | null;
  readonly status: MockQuestionStatus;
}

export interface MockTestGradeResult {
  readonly examKey: string;
  readonly setSlug: string;
  readonly title: string;
  readonly counts: {
    readonly correct: number;
    readonly incorrect: number;
    readonly skipped: number;
  };
  readonly review: readonly MockQuestionReview[];
  readonly retryQuestionIds: readonly string[];
}

export class MockTestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MockTestValidationError';
  }
}

/** Stage 3 boundary: versioned exam rules for future verified timed mocks. */
export interface ExamRuleSection {
  readonly sectionId: string;
  readonly label: string;
  readonly questionQuota: number;
  readonly qualifyingOnly: boolean;
  readonly durationSeconds: number | null;
  readonly allowRevisit: boolean;
}

export interface ExamRuleVersion {
  readonly id: string;
  readonly examKey: string;
  readonly stageId: string;
  readonly paperTypeId: string;
  readonly version: string;
  readonly coveredCycles: readonly number[];
  readonly verificationStatus: VerificationStatus;
  readonly sourceUrl: string | null;
  readonly sourceReference: string | null;
  readonly overallDurationSeconds: number;
  readonly sections: readonly ExamRuleSection[];
  /** Scaled integer arithmetic (e.g. 100 = 1.00 mark) avoids floating-point drift. */
  readonly markingScale: number;
  readonly correctAwardScaled: number;
  readonly incorrectPenaltyScaled: number;
  readonly natIncorrectPenaltyScaled?: number;
  readonly blankAwardScaled: number;
}

export function canEnableTimedMock(
  rule: ExamRuleVersion,
  availableBySection: Readonly<Record<string, number>>,
): boolean {
  if (rule.verificationStatus !== 'verified') return false;
  if (rule.sections.length === 0) return false;
  return rule.sections.every(
    (section) =>
      (availableBySection[section.sectionId] ?? 0) >= section.questionQuota,
  );
}

const SECTION_LABELS: Readonly<Record<string, string>> = {
  'quantitative-aptitude': 'Quantitative Aptitude',
  reasoning: 'Reasoning',
  english: 'English',
  'general-awareness': 'General Awareness',
  'computer-knowledge': 'Computer Knowledge',
};

export function formatMockTestLabel(slug: string | null | undefined): string {
  if (!slug) return 'General';
  if (SECTION_LABELS[slug]) return SECTION_LABELS[slug];
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function validateMockTestFixture(
  fixture: StoredMockTestFixture,
): StoredMockTestFixture {
  if (!fixture.exam?.examKey || !fixture.sourcePaper?.id) {
    throw new Error(
      'Mock test fixture requires exam.examKey and sourcePaper.id',
    );
  }
  const questions: readonly StoredQuestionRecord[] = fixture.questions;
  if (questions.length === 0) {
    throw new Error(
      `Mock test fixture ${fixture.sourcePaper.id} has no questions`,
    );
  }

  const seenQuestionIds = new Set<string>();
  for (const question of questions) {
    if (!question.id || seenQuestionIds.has(question.id)) {
      throw new Error(`Duplicate or missing question id: ${question.id}`);
    }
    seenQuestionIds.add(question.id);

    if (question.sourcePaperId !== fixture.sourcePaper.id) {
      throw new Error(
        `Question ${question.id} sourcePaperId does not match ${fixture.sourcePaper.id}`,
      );
    }

    extractOptionalDiagramFields(question);

    if (question.questionType === 'nat') {
      if (question.options.length !== 0) {
        throw new Error(`NAT question ${question.id} must not have options`);
      }
      if (question.correctOptionId !== '') {
        throw new Error(
          `NAT question ${question.id} must have an empty correctOptionId`,
        );
      }
      if (question.correctOptionIds && question.correctOptionIds.length > 0) {
        throw new Error(
          `NAT question ${question.id} must not have correctOptionIds`,
        );
      }
      if (
        typeof question.natMin !== 'number' ||
        typeof question.natMax !== 'number' ||
        !Number.isFinite(question.natMin) ||
        !Number.isFinite(question.natMax) ||
        question.natMin > question.natMax
      ) {
        throw new Error(
          `NAT question ${question.id} must have finite natMin <= natMax`,
        );
      }
      continue;
    }

    const seenOptionIds = new Set<string>();
    for (const opt of question.options) {
      if (!opt.id || seenOptionIds.has(opt.id)) {
        throw new Error(
          `Duplicate or missing option id ${opt.id} on question ${question.id}`,
        );
      }
      const optDiagrams = extractOptionalDiagramFields(opt);
      if (
        !opt.text.trim() &&
        !optDiagrams.diagramUrl &&
        !optDiagrams.diagramSvg
      ) {
        throw new Error(
          `Option ${opt.id} on question ${question.id} must have text or a diagram`,
        );
      }
      seenOptionIds.add(opt.id);
    }

    if (!seenOptionIds.has(question.correctOptionId)) {
      throw new Error(
        `Question ${question.id} correctOptionId "${question.correctOptionId}" is not in options`,
      );
    }
  }
  return fixture;
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_FILES = ['ssc-cgl-2024-tier-2-preview.json'] as const;

function resolveMockTestsDir(): string {
  const cwdPath = path.resolve(process.cwd(), 'content/mock-tests');
  if (fs.existsSync(cwdPath)) return cwdPath;
  return path.resolve(MODULE_DIR, '../../content/mock-tests');
}

function loadValidatedFixtures(): StoredMockTestFixture[] {
  const dir = resolveMockTestsDir();
  const seenPaperIds = new Set<string>();
  const seenQuestionIds = new Set<string>();

  return FIXTURE_FILES.map((fileName) => {
    const raw = fs.readFileSync(path.join(dir, fileName), 'utf8');
    const parsed = validateMockTestFixture(
      JSON.parse(raw) as StoredMockTestFixture,
    );
    if (seenPaperIds.has(parsed.sourcePaper.id)) {
      throw new Error(`Duplicate source paper id: ${parsed.sourcePaper.id}`);
    }
    seenPaperIds.add(parsed.sourcePaper.id);
    for (const q of parsed.questions) {
      if (seenQuestionIds.has(q.id)) {
        throw new Error(`Duplicate global question id: ${q.id}`);
      }
      seenQuestionIds.add(q.id);
    }
    return parsed;
  });
}

function sourcePaperSlug(paper: StoredSourcePaperRecord): string {
  return (
    paper.setSlug ??
    `${paper.examCycleYear}-${paper.stageId}-${paper.paperTypeId}`
  );
}

export function getMockTestCatalogue(): MockTestExamCatalogueItem[] {
  const fixtures = loadValidatedFixtures();
  const byExam = new Map<string, StoredMockTestFixture[]>();
  for (const fixture of fixtures) {
    const list = byExam.get(fixture.exam.examKey) ?? [];
    list.push(fixture);
    byExam.set(fixture.exam.examKey, list);
  }

  return Array.from(byExam.values()).map((examFixtures) => {
    const first = examFixtures[0];
    const totalQuestions = examFixtures.reduce(
      (sum, f) => sum + f.questions.length,
      0,
    );
    const latestCycleYear = Math.max(
      ...examFixtures.map((f) => f.sourcePaper.examCycleYear),
    );
    return {
      groupId: first.exam.groupId,
      groupLabel: first.exam.groupLabel,
      examKey: first.exam.examKey,
      examName: first.exam.examName,
      examFullName: first.exam.examFullName,
      stageLabel: first.sourcePaper.stageLabel,
      paperTypeLabel: first.sourcePaper.paperTypeLabel,
      latestCycleYear,
      questionCount: totalQuestions,
      setCount: examFixtures.length,
      verificationStatus: first.sourcePaper.verificationStatus,
    };
  });
}

export function getMockTestExamPage(
  examKey: string,
): MockTestExamPageData | null {
  const fixtures = loadValidatedFixtures().filter(
    (f) => f.exam.examKey === examKey,
  );
  if (fixtures.length === 0) return null;

  const first = fixtures[0];
  const allQuestions = fixtures.flatMap((f) => f.questions);

  const sectionCounts = new Map<string, number>();
  const topicCounts = new Map<
    string,
    { sectionId: string; topicId: string; count: number }
  >();

  for (const q of allQuestions) {
    sectionCounts.set(q.sectionId, (sectionCounts.get(q.sectionId) ?? 0) + 1);
    if (q.topicId) {
      const key = `${q.sectionId}--${q.topicId}`;
      const prev = topicCounts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        topicCounts.set(key, {
          sectionId: q.sectionId,
          topicId: q.topicId,
          count: 1,
        });
      }
    }
  }

  const sourcePapers: MockTestSourcePaperSummary[] = fixtures.map((f) => ({
    id: f.sourcePaper.id,
    setSlug: sourcePaperSlug(f.sourcePaper),
    title: f.sourcePaper.title,
    examCycleYear: f.sourcePaper.examCycleYear,
    stageLabel: f.sourcePaper.stageLabel,
    paperTypeLabel: f.sourcePaper.paperTypeLabel,
    sittingDate: f.sourcePaper.sittingDate,
    shift: f.sourcePaper.shift,
    verificationStatus: f.sourcePaper.verificationStatus,
    questionCount: f.questions.length,
  }));

  const sections: MockTestSectionSummary[] = Array.from(
    sectionCounts.entries(),
  ).map(([sectionId, questionCount]) => ({
    sectionId,
    label: formatMockTestLabel(sectionId),
    setSlug: `section-${sectionId}`,
    questionCount,
  }));

  const topics: MockTestTopicSummary[] = Array.from(topicCounts.values()).map(
    ({ sectionId, topicId, count }) => ({
      sectionId,
      sectionLabel: formatMockTestLabel(sectionId),
      topicId,
      label: formatMockTestLabel(topicId),
      setSlug: `topic-${sectionId}--${topicId}`,
      questionCount: count,
    }),
  );

  return {
    exam: first.exam,
    sourcePapers,
    sections,
    topics,
    totalQuestions: allQuestions.length,
  };
}

function resolveSetQuestions(
  examKey: string,
  setSlug: string,
): {
  fixture: StoredMockTestFixture;
  kind: PracticeSetKind;
  title: string;
  questions: readonly StoredQuestionRecord[];
} | null {
  const fixtures = loadValidatedFixtures().filter(
    (f) => f.exam.examKey === examKey,
  );
  if (fixtures.length === 0) return null;

  const paperFixture = fixtures.find(
    (f) => sourcePaperSlug(f.sourcePaper) === setSlug,
  );
  if (paperFixture) {
    return {
      fixture: paperFixture,
      kind: 'source-paper',
      title: paperFixture.sourcePaper.title,
      questions: paperFixture.questions,
    };
  }

  const first = fixtures[0];
  const allQuestions = fixtures.flatMap((f) => f.questions);

  if (setSlug.startsWith('section-')) {
    const sectionId = setSlug.slice('section-'.length);
    const matching = allQuestions.filter((q) => q.sectionId === sectionId);
    if (matching.length === 0) return null;
    const label = formatMockTestLabel(sectionId);
    return {
      fixture: first,
      kind: 'section',
      title: `${first.exam.examName} · ${label} (${matching.length} ${matching.length === 1 ? 'question' : 'questions'})`,
      questions: matching,
    };
  }

  if (setSlug.startsWith('topic-')) {
    const rest = setSlug.slice('topic-'.length);
    const [sectionId, topicId] = rest.split('--');
    if (!sectionId || !topicId) return null;
    const matching = allQuestions.filter(
      (q) => q.sectionId === sectionId && q.topicId === topicId,
    );
    if (matching.length === 0) return null;
    const topicLabel = formatMockTestLabel(topicId);
    return {
      fixture: first,
      kind: 'topic',
      title: `${first.exam.examName} · ${topicLabel} (${matching.length} ${matching.length === 1 ? 'question' : 'questions'})`,
      questions: matching,
    };
  }

  return null;
}

export function getStoredQuestionsForSet(
  examKey: string,
  setSlug: string,
): {
  readonly title: string;
  readonly questions: readonly StoredQuestionRecord[];
} | null {
  const resolved = resolveSetQuestions(examKey, setSlug);
  if (!resolved) return null;
  return { title: resolved.title, questions: resolved.questions };
}

export function getMockTestSetForClient(
  examKey: string,
  setSlug: string,
): ClientMockTestSet | null {
  const resolved = resolveSetQuestions(examKey, setSlug);
  if (!resolved) return null;
  const { fixture, kind, title, questions } = resolved;

  return {
    examKey: fixture.exam.examKey,
    examName: fixture.exam.examName,
    setSlug,
    kind,
    title,
    stageLabel: fixture.sourcePaper.stageLabel,
    paperTypeLabel: fixture.sourcePaper.paperTypeLabel,
    examCycleYear: fixture.sourcePaper.examCycleYear,
    sittingDate: fixture.sourcePaper.sittingDate,
    shift: fixture.sourcePaper.shift,
    verificationStatus: fixture.sourcePaper.verificationStatus,
    previewNote:
      'Local preview with derived answers. Sitting date and paper attribution are draft metadata pending source verification.',
    questionCount: questions.length,
    questions: questions.map((q) => {
      if (isNatQuestion(q)) {
        return {
          questionType: 'nat' as const,
          id: q.id,
          sourcePaperId: q.sourcePaperId,
          sourceQuestionNumber: q.sourceQuestionNumber,
          sectionId: q.sectionId,
          sectionLabel: formatMockTestLabel(q.sectionId),
          topicId: q.topicId,
          topicLabel: formatMockTestLabel(q.topicId),
          prompt: q.prompt,
          ...extractOptionalDiagramFields(q),
          options: [],
        };
      }
      return {
        id: q.id,
        sourcePaperId: q.sourcePaperId,
        sourceQuestionNumber: q.sourceQuestionNumber,
        sectionId: q.sectionId,
        sectionLabel: formatMockTestLabel(q.sectionId),
        topicId: q.topicId,
        topicLabel: formatMockTestLabel(q.topicId),
        prompt: q.prompt,
        ...extractOptionalDiagramFields(q),
        options: q.options.map((opt) => ({
          id: opt.id,
          text: opt.text,
          ...extractOptionalDiagramFields(opt),
        })),
      };
    }),
  };
}

export function validateMockTestAnswer(
  question: StoredQuestionRecord,
  answer: MockTestAnswer | undefined,
): void {
  if (answer == null) return;
  if (typeof answer === 'string' && answer.trim().length === 0) return;
  if (isNatQuestion(question)) {
    if (typeof answer !== 'string' || parseNatAnswer(answer) === null) {
      throw new MockTestValidationError(
        `Answer for NAT question "${question.id}" must be a valid finite decimal number.`,
      );
    }
    return;
  }
  const optionIds = Array.isArray(answer) ? answer : [answer];
  if (
    Array.isArray(answer) !== isMultiSelectQuestion(question) ||
    new Set(optionIds).size !== optionIds.length ||
    optionIds.some((id) => !question.options.some((option) => option.id === id))
  ) {
    throw new MockTestValidationError(
      `Option "${optionIds.join(', ')}" does not exist on question "${question.id}" or the selection type is invalid.`,
    );
  }
}

export function gradeQuestionList(
  targetQuestions: readonly StoredQuestionRecord[],
  answers: Readonly<Record<string, MockTestAnswer | undefined>>,
): {
  counts: { correct: number; incorrect: number; skipped: number };
  review: readonly MockQuestionReview[];
  retryQuestionIds: readonly string[];
} {
  const allowedById = new Map(targetQuestions.map((q) => [q.id, q]));

  for (const [questionId, rawChoice] of Object.entries(answers)) {
    const question = allowedById.get(questionId);
    if (!question) {
      throw new MockTestValidationError(
        `Question "${questionId}" does not belong to this attempt.`,
      );
    }
    validateMockTestAnswer(question, rawChoice);
  }

  let correct = 0;
  let incorrect = 0;
  let skipped = 0;
  const retryQuestionIds: string[] = [];

  const review: MockQuestionReview[] = targetQuestions.map((question) => {
    const rawChoice = answers[question.id];

    if (isNatQuestion(question)) {
      const submittedText =
        typeof rawChoice === 'string' ? normalizeNatInput(rawChoice) : null;
      const natRange =
        typeof question.natMin === 'number' &&
        typeof question.natMax === 'number' &&
        Number.isFinite(question.natMin) &&
        Number.isFinite(question.natMax) &&
        question.natMin <= question.natMax
          ? { min: question.natMin, max: question.natMax }
          : undefined;

      let status: MockQuestionStatus;
      if (submittedText === null) {
        status = 'skipped';
        skipped += 1;
        retryQuestionIds.push(question.id);
      } else if (!natRange) {
        throw new MockTestValidationError(
          `NAT question "${question.id}" is missing valid numeric bounds.`,
        );
      } else {
        const parsed = parseNatAnswer(submittedText);
        if (
          parsed !== null &&
          isNatAnswerInRange(parsed, natRange.min, natRange.max)
        ) {
          status = 'correct';
          correct += 1;
        } else {
          status = 'incorrect';
          incorrect += 1;
          retryQuestionIds.push(question.id);
        }
      }

      return {
        questionType: 'nat',
        id: question.id,
        sourceQuestionNumber: question.sourceQuestionNumber,
        sectionId: question.sectionId,
        sectionLabel: formatMockTestLabel(question.sectionId),
        topicId: question.topicId,
        topicLabel: formatMockTestLabel(question.topicId),
        selectedOptionId: null,
        submittedText,
        ...(natRange ? { natRange } : {}),
        derivedAnswerOptionId: '',
        answerSource: question.answerSource,
        explanation: question.explanation ?? null,
        status,
      };
    }

    const selectedOptionId =
      typeof rawChoice === 'string' && rawChoice.trim().length > 0
        ? rawChoice
        : null;

    const selectedOptionIds = Array.isArray(rawChoice) ? rawChoice : [];
    const acceptedOptionIds = question.correctOptionIds;
    const isOrMatch = isOrMatchQuestion(question);
    const isMultiSelect = isMultiSelectQuestion(question);
    let status: MockQuestionStatus;
    if (selectedOptionId === null && selectedOptionIds.length === 0) {
      status = 'skipped';
      skipped += 1;
      retryQuestionIds.push(question.id);
    } else if (
      isOrMatch
        ? selectedOptionId !== null &&
          Boolean(acceptedOptionIds?.includes(selectedOptionId))
        : isMultiSelect
          ? selectedOptionIds.length === acceptedOptionIds!.length &&
            selectedOptionIds.every((id) => acceptedOptionIds!.includes(id))
          : selectedOptionId === question.correctOptionId
    ) {
      status = 'correct';
      correct += 1;
    } else {
      status = 'incorrect';
      incorrect += 1;
      retryQuestionIds.push(question.id);
    }

    return {
      id: question.id,
      sourceQuestionNumber: question.sourceQuestionNumber,
      sectionId: question.sectionId,
      sectionLabel: formatMockTestLabel(question.sectionId),
      topicId: question.topicId,
      topicLabel: formatMockTestLabel(question.topicId),
      selectedOptionId,
      ...(isOrMatch
        ? { acceptedOptionIds, answerMatchMode: 'any' as const }
        : isMultiSelect
          ? { selectedOptionIds, acceptedOptionIds }
          : {}),
      derivedAnswerOptionId: question.correctOptionId,
      answerSource: question.answerSource,
      explanation: question.explanation ?? null,
      status,
    };
  });

  return {
    counts: { correct, incorrect, skipped },
    review,
    retryQuestionIds,
  };
}

export function gradeMockTestSubmission(
  examKey: string,
  setSlug: string,
  answers: Readonly<Record<string, MockTestAnswer | undefined>>,
  questionIds?: readonly string[],
): MockTestGradeResult | null {
  const resolved = resolveSetQuestions(examKey, setSlug);
  if (!resolved) return null;

  const { fixture, title } = resolved;
  const byId = new Map(resolved.questions.map((q) => [q.id, q]));

  let targetQuestions: readonly StoredQuestionRecord[];
  if (questionIds && questionIds.length > 0) {
    const subset: StoredQuestionRecord[] = [];
    const seen = new Set<string>();
    for (const id of questionIds) {
      if (seen.has(id)) continue;
      const found = byId.get(id);
      if (!found) {
        throw new MockTestValidationError(
          `Retry question "${id}" does not belong to this set.`,
        );
      }
      seen.add(id);
      subset.push(found);
    }
    targetQuestions = subset;
  } else {
    targetQuestions = resolved.questions;
  }

  const graded = gradeQuestionList(targetQuestions, answers);

  return {
    examKey: fixture.exam.examKey,
    setSlug,
    title,
    counts: graded.counts,
    review: graded.review,
    retryQuestionIds: graded.retryQuestionIds,
  };
}

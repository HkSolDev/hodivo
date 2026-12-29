import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  MockTestValidationError,
  gradeQuestionList,
  isMultiSelectQuestion,
  isNatQuestion,
  type MockQuestionReview,
  type MockTestAnswer,
  type StoredQuestionRecord,
  type VerificationStatus,
} from './mock-tests.js';

export interface RuleSourceCitation {
  readonly url: string;
  readonly reference: string;
  readonly supports: readonly string[];
}

export interface ExamTimedGroup {
  readonly groupId: string;
  readonly label: string;
  readonly order: number;
  readonly durationSeconds: number;
  readonly allowRevisit: boolean;
  readonly sectionIds: readonly string[];
}

export interface SeparateQualifyingSession {
  readonly sessionId: string;
  readonly label: string;
  readonly taskCount: number;
  readonly durationSeconds: number;
  readonly qualifyingOnly: true;
  readonly qualifyingThresholdPolicy: string;
}

export interface ExamRuleSection {
  readonly sectionId: string;
  readonly label: string;
  readonly timedGroupId?: string;
  readonly questionQuota: number;
  readonly qualifyingOnly: boolean;
  readonly qualifyingThresholdScaled?: number | null;
  readonly qualifyingThresholdPolicy?: string | null;
  readonly durationSeconds: number | null;
  readonly allowRevisit: boolean;
}

export interface MarkingScheme {
  /** Scaled integer arithmetic (e.g. 100 = 1.00 mark) avoids floating-point drift. */
  readonly markingScale: number;
  readonly correctAwardScaled: number;
  readonly incorrectPenaltyScaled: number;
  readonly blankAwardScaled: number;
}

export interface QuestionWeightRange {
  readonly minQuestionNumber: number;
  readonly maxQuestionNumber: number;
  readonly weight: number;
}

export interface ExamRuleVersion extends MarkingScheme {
  readonly multiSelectIncorrectPenaltyScaled?: number;
  readonly natIncorrectPenaltyScaled?: number;
  readonly questionWeights?: Readonly<Record<string, number>>;
  readonly questionWeightRanges?: readonly QuestionWeightRange[];
  readonly id: string;
  readonly examKey: string;
  readonly stageId: string;
  readonly paperTypeId: string;
  readonly version: string;
  readonly coveredCycles: readonly number[];
  readonly verificationStatus: VerificationStatus;
  readonly sourceUrl: string | null;
  readonly sourceReference: string | null;
  readonly sources?: readonly RuleSourceCitation[];
  readonly overallDurationSeconds: number;
  readonly totalQuestions?: number;
  readonly timedGroups?: readonly ExamTimedGroup[];
  readonly sections: readonly ExamRuleSection[];
  readonly separateSessions?: readonly SeparateQualifyingSession[];
  readonly unresolvedDetails?: readonly string[];
}

export interface CustomFixedSetDefinition {
  readonly id: string;
  readonly title: string;
  readonly questionIds: readonly string[];
  readonly durationSeconds: number | null;
  readonly marking: MarkingScheme | null;
  readonly declaredSectionQuotas?: Readonly<Record<string, number>>;
  readonly ruleVersionId?: string | null;
}

export interface ResolvedCustomFixedSet {
  readonly id: string;
  readonly title: string;
  readonly questionCount: number;
  readonly durationSeconds: number | null;
  readonly marking: MarkingScheme | null;
  readonly questions: readonly StoredQuestionRecord[];
}

export interface SectionScoreSummary {
  readonly sectionId: string;
  readonly label: string;
  readonly qualifyingOnly: boolean;
  readonly qualifyingStatus: 'qualified' | 'not_qualified' | null;
  readonly correct: number;
  readonly incorrect: number;
  readonly skipped: number;
  readonly marksScaled: number;
  readonly maxMarksScaled: number;
}

export interface ScoredMockResult {
  readonly ruleVersionId: string | null;
  readonly ruleLabel: string | null;
  readonly counts: {
    readonly correct: number;
    readonly incorrect: number;
    readonly skipped: number;
  };
  readonly markingScale: number | null;
  readonly overallMarksScaled: number | null;
  readonly maxMarksScaled: number | null;
  readonly rawMaxMarksScaled: number | null;
  readonly markingBreakdown: string | null;
  readonly sectionScores: readonly SectionScoreSummary[];
  readonly review: readonly MockQuestionReview[];
  readonly retryQuestionIds: readonly string[];
}

export function formatScaledMarks(scaled: number, scale: number): string {
  if (scale === 3 && scaled % 3 !== 0) {
    const absolute = Math.abs(scaled);
    const whole = Math.floor(absolute / 3);
    return `${scaled < 0 ? '−' : ''}${whole || ''}${absolute % 3 === 1 ? '⅓' : '⅔'}`;
  }
  const value = scaled / scale;
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace(/\.?0+$/, '');
}

export interface TimedGroupWindow {
  readonly groupId: string;
  readonly order: number;
  readonly opensAtMs: number;
  readonly closesAtMs: number;
  readonly sectionIds: readonly string[];
}

export interface FrozenMockAttempt {
  readonly attemptId: string;
  readonly examKey: string;
  readonly setSlug: string;
  readonly title: string;
  readonly questionIds: readonly string[];
  readonly questions: readonly StoredQuestionRecord[];
  readonly rule: ExamRuleVersion | null;
  readonly startedAtMs: number;
  readonly deadlineAtMs: number | null;
  readonly groupWindows: readonly TimedGroupWindow[];
  readonly parentAttemptId: string | null;
}

export function ruleScopeKey(
  examKey: string,
  stageId: string,
  paperTypeId: string,
): string {
  return `${examKey}/${stageId}/${paperTypeId}`;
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

export function validateQuestionWeightRanges(
  rule: Pick<
    ExamRuleVersion,
    'id' | 'questionWeights' | 'questionWeightRanges'
  >,
): void {
  if (
    rule.questionWeights !== undefined &&
    rule.questionWeightRanges !== undefined
  ) {
    throw new MockTestValidationError(
      `Rule "${rule.id}" cannot define both questionWeights and questionWeightRanges.`,
    );
  }
  if (rule.questionWeightRanges === undefined) {
    return;
  }
  const rawRanges: unknown = rule.questionWeightRanges;
  if (!Array.isArray(rawRanges) || rawRanges.length === 0) {
    throw new MockTestValidationError(
      `Invalid questionWeightRanges for rule "${rule.id}": expected a non-empty array.`,
    );
  }
  const ranges = rule.questionWeightRanges;
  for (const range of ranges) {
    if (
      !range ||
      typeof range !== 'object' ||
      !Number.isSafeInteger(range.minQuestionNumber) ||
      range.minQuestionNumber < 1 ||
      !Number.isSafeInteger(range.maxQuestionNumber) ||
      range.maxQuestionNumber < 1 ||
      !Number.isSafeInteger(range.weight) ||
      range.weight < 1 ||
      range.minQuestionNumber > range.maxQuestionNumber
    ) {
      throw new MockTestValidationError(
        `Invalid questionWeightRanges entry for rule "${rule.id}".`,
      );
    }
  }
  const sorted = [...ranges].sort(
    (a, b) =>
      a.minQuestionNumber - b.minQuestionNumber ||
      a.maxQuestionNumber - b.maxQuestionNumber,
  );
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (prev && curr && prev.maxQuestionNumber >= curr.minQuestionNumber) {
      throw new MockTestValidationError(
        `Overlapping questionWeightRanges in rule "${rule.id}": [${prev.minQuestionNumber}-${prev.maxQuestionNumber}] and [${curr.minQuestionNumber}-${curr.maxQuestionNumber}].`,
      );
    }
  }
}

export function resolveQuestionWeight(
  rule: Pick<
    ExamRuleVersion,
    'id' | 'questionWeights' | 'questionWeightRanges'
  >,
  item: { readonly id: string; readonly sourceQuestionNumber?: number },
): number {
  if (rule.questionWeights !== undefined) {
    const weight = rule.questionWeights[item.id];
    if (!Number.isSafeInteger(weight) || weight < 1) {
      throw new MockTestValidationError(
        `Missing or invalid weight for question "${item.id}".`,
      );
    }
    return weight;
  }
  if (rule.questionWeightRanges !== undefined) {
    const qNum = item.sourceQuestionNumber;
    if (typeof qNum !== 'number' || !Number.isSafeInteger(qNum) || qNum < 1) {
      throw new MockTestValidationError(
        `Missing or invalid sourceQuestionNumber for question "${item.id}" in rule "${rule.id}".`,
      );
    }
    const matched = rule.questionWeightRanges.find(
      (range) =>
        qNum >= range.minQuestionNumber && qNum <= range.maxQuestionNumber,
    );
    if (!matched) {
      throw new MockTestValidationError(
        `No weight range matches question "${item.id}" (#${qNum}) in rule "${rule.id}".`,
      );
    }
    return matched.weight;
  }
  return 1;
}

export class MockTestRuleRegistry {
  private readonly byId = new Map<string, ExamRuleVersion>();
  private readonly byScope = new Map<string, ExamRuleVersion[]>();
  private readonly currentByScope = new Map<string, string>();

  register(
    rule: ExamRuleVersion,
    options?: { isCurrentPattern?: boolean },
  ): void {
    if (this.byId.has(rule.id)) {
      throw new MockTestValidationError(
        `Duplicate rule version id "${rule.id}".`,
      );
    }
    if (
      rule.totalQuestions !== undefined &&
      (!Number.isSafeInteger(rule.totalQuestions) || rule.totalQuestions <= 0)
    ) {
      throw new MockTestValidationError(
        `Invalid totalQuestions for rule "${rule.id}".`,
      );
    }
    if (
      rule.natIncorrectPenaltyScaled !== undefined &&
      (!Number.isSafeInteger(rule.natIncorrectPenaltyScaled) ||
        rule.natIncorrectPenaltyScaled < 0)
    ) {
      throw new MockTestValidationError(
        `Invalid natIncorrectPenaltyScaled for rule "${rule.id}": expected a non-negative safe integer.`,
      );
    }
    validateQuestionWeightRanges(rule);
    const frozenRule = Object.freeze({
      ...rule,
      coveredCycles: Object.freeze([...rule.coveredCycles]),
      sections: Object.freeze(
        rule.sections.map((s) => Object.freeze({ ...s })),
      ),
      ...(rule.questionWeightRanges !== undefined
        ? {
            questionWeightRanges: Object.freeze(
              rule.questionWeightRanges.map((r) => Object.freeze({ ...r })),
            ),
          }
        : {}),
    });
    this.byId.set(frozenRule.id, frozenRule);
    const scope = ruleScopeKey(
      frozenRule.examKey,
      frozenRule.stageId,
      frozenRule.paperTypeId,
    );
    const list = this.byScope.get(scope) ?? [];
    list.push(frozenRule);
    this.byScope.set(scope, list);
    if (options?.isCurrentPattern) {
      this.currentByScope.set(scope, frozenRule.id);
    }
  }

  getById(ruleId: string): ExamRuleVersion | null {
    return this.byId.get(ruleId) ?? null;
  }

  latestVerified(examKey: string): ExamRuleVersion | null {
    let latest: ExamRuleVersion | null = null;
    for (const rule of this.byId.values()) {
      if (rule.examKey !== examKey || rule.verificationStatus !== 'verified')
        continue;
      if (
        !latest ||
        rule.version.localeCompare(latest.version, 'en', { numeric: true }) > 0
      )
        latest = rule;
    }
    return latest;
  }

  getByScope(
    examKey: string,
    stageId: string,
    paperTypeId: string,
  ): readonly ExamRuleVersion[] {
    return this.byScope.get(ruleScopeKey(examKey, stageId, paperTypeId)) ?? [];
  }

  getCurrentPattern(
    examKey: string,
    stageId: string,
    paperTypeId: string,
  ): ExamRuleVersion | null {
    const id = this.currentByScope.get(
      ruleScopeKey(examKey, stageId, paperTypeId),
    );
    return id ? (this.byId.get(id) ?? null) : null;
  }
}

export function resolveHistoricalPaperRule(
  registry: MockTestRuleRegistry,
  paper: {
    examKey: string;
    stageId: string;
    paperTypeId: string;
    examCycleYear: number;
    ruleVersionId?: string | null;
  },
): ExamRuleVersion | null {
  if (paper.ruleVersionId) {
    const direct = registry.getById(paper.ruleVersionId);
    if (
      direct &&
      direct.examKey === paper.examKey &&
      direct.stageId === paper.stageId &&
      direct.paperTypeId === paper.paperTypeId &&
      direct.coveredCycles.includes(paper.examCycleYear)
    ) {
      return direct;
    }
    return null;
  }
  const candidates = registry.getByScope(
    paper.examKey,
    paper.stageId,
    paper.paperTypeId,
  );
  return (
    candidates.find((rule) =>
      rule.coveredCycles.includes(paper.examCycleYear),
    ) ?? null
  );
}

export function resolveCustomFixedSet(
  definition: CustomFixedSetDefinition,
  questionBank: readonly StoredQuestionRecord[],
): ResolvedCustomFixedSet {
  const byId = new Map(questionBank.map((q) => [q.id, q]));
  const questions: StoredQuestionRecord[] = [];
  const seenIds = new Set<string>();
  for (const id of definition.questionIds) {
    if (seenIds.has(id)) {
      throw new MockTestValidationError(
        `Custom fixed set "${definition.id}" contains duplicate question id "${id}".`,
      );
    }
    seenIds.add(id);
    const found = byId.get(id);
    if (!found) {
      throw new MockTestValidationError(
        `Custom fixed set "${definition.id}" references missing question "${id}".`,
      );
    }
    questions.push(found);
  }

  if (definition.declaredSectionQuotas) {
    const actualBySection = new Map<string, number>();
    for (const q of questions) {
      actualBySection.set(
        q.sectionId,
        (actualBySection.get(q.sectionId) ?? 0) + 1,
      );
    }
    const allSections = new Set([
      ...Object.keys(definition.declaredSectionQuotas),
      ...actualBySection.keys(),
    ]);
    for (const sectionId of allSections) {
      const expectedCount = definition.declaredSectionQuotas[sectionId] ?? 0;
      const actual = actualBySection.get(sectionId) ?? 0;
      if (actual !== expectedCount) {
        throw new MockTestValidationError(
          `Custom fixed set "${definition.id}" section quota mismatch for "${sectionId}": declared ${expectedCount}, found ${actual}.`,
        );
      }
    }
  }

  return {
    id: definition.id,
    title: definition.title,
    questionCount: questions.length,
    durationSeconds: definition.durationSeconds,
    marking: definition.marking,
    questions,
  };
}

export function resolveGeneratedMock(
  registry: MockTestRuleRegistry,
  request: {
    examKey: string;
    stageId: string;
    paperTypeId: string;
    /** Pass `'current'` for the configured current pattern, or an explicit rule version ID. */
    patternSelection: string;
    language?: string;
    sourcePapers?: Readonly<
      Record<
        string,
        {
          readonly examKey: string;
          readonly stageId: string;
          readonly paperTypeId: string;
        }
      >
    >;
  },
  questionBank: readonly StoredQuestionRecord[],
):
  | {
      readonly available: true;
      readonly rule: ExamRuleVersion;
      readonly questions: readonly StoredQuestionRecord[];
    }
  | {
      readonly available: false;
      readonly rule: ExamRuleVersion | null;
      readonly missingSections: readonly {
        readonly sectionId: string;
        readonly required: number;
        readonly available: number;
      }[];
    } {
  const rule =
    request.patternSelection === 'current'
      ? registry.getCurrentPattern(
          request.examKey,
          request.stageId,
          request.paperTypeId,
        )
      : registry.getById(request.patternSelection);

  if (
    !rule ||
    rule.verificationStatus !== 'verified' ||
    rule.examKey !== request.examKey ||
    rule.stageId !== request.stageId ||
    rule.paperTypeId !== request.paperTypeId
  ) {
    return { available: false, rule: null, missingSections: [] };
  }

  const bySection = new Map<string, StoredQuestionRecord[]>();
  const dedupedIds = new Set<string>();
  for (const q of questionBank) {
    if (dedupedIds.has(q.id)) continue;
    if (q.answerSource !== 'official_final') continue;
    if (request.language && q.language !== request.language) continue;
    if (request.sourcePapers) {
      const paper = request.sourcePapers[q.sourcePaperId];
      if (
        !paper ||
        paper.examKey !== request.examKey ||
        paper.stageId !== request.stageId ||
        paper.paperTypeId !== request.paperTypeId
      ) {
        continue;
      }
    }
    dedupedIds.add(q.id);
    const list = bySection.get(q.sectionId) ?? [];
    list.push(q);
    bySection.set(q.sectionId, list);
  }

  const missingSections: Array<{
    sectionId: string;
    required: number;
    available: number;
  }> = [];
  const selected: StoredQuestionRecord[] = [];
  const usedIds = new Set<string>();

  for (const section of rule.sections) {
    const eligible = (bySection.get(section.sectionId) ?? []).filter(
      (q) => !usedIds.has(q.id),
    );
    if (eligible.length < section.questionQuota) {
      missingSections.push({
        sectionId: section.sectionId,
        required: section.questionQuota,
        available: eligible.length,
      });
    } else {
      for (const q of eligible.slice(0, section.questionQuota)) {
        usedIds.add(q.id);
        selected.push(q);
      }
    }
  }

  if (missingSections.length > 0) {
    return { available: false, rule, missingSections };
  }

  return { available: true, rule, questions: selected };
}

export function scoreQuestionsWithRule(
  questions: readonly StoredQuestionRecord[],
  answers: Readonly<Record<string, MockTestAnswer | undefined>>,
  rule: ExamRuleVersion | null,
): ScoredMockResult {
  const graded = gradeQuestionList(questions, answers);

  if (!rule) {
    return {
      ruleVersionId: null,
      ruleLabel: null,
      counts: graded.counts,
      markingScale: null,
      overallMarksScaled: null,
      maxMarksScaled: null,
      rawMaxMarksScaled: null,
      markingBreakdown: null,
      sectionScores: [],
      review: graded.review,
      retryQuestionIds: graded.retryQuestionIds,
    };
  }

  if (
    rule.natIncorrectPenaltyScaled !== undefined &&
    (!Number.isSafeInteger(rule.natIncorrectPenaltyScaled) ||
      rule.natIncorrectPenaltyScaled < 0)
  ) {
    throw new MockTestValidationError(
      `Invalid natIncorrectPenaltyScaled for rule "${rule.id}": expected a non-negative safe integer.`,
    );
  }
  validateQuestionWeightRanges(rule);

  const ruleSectionById = new Map(rule.sections.map((s) => [s.sectionId, s]));
  const sectionAccum = new Map<
    string,
    {
      label: string;
      qualifyingOnly: boolean;
      qualifyingThresholdScaled: number | null;
      correct: number;
      incorrect: number;
      skipped: number;
      marksScaled: number;
      maxMarksScaled: number;
    }
  >();

  let meritEarned = 0;
  let meritDeducted = 0;
  const review = graded.review.map((item) => {
    const ruleSec = ruleSectionById.get(item.sectionId);
    const entry = sectionAccum.get(item.sectionId) ?? {
      label: ruleSec?.label ?? item.sectionLabel,
      qualifyingOnly: ruleSec?.qualifyingOnly ?? false,
      qualifyingThresholdScaled: ruleSec?.qualifyingThresholdScaled ?? null,
      correct: 0,
      incorrect: 0,
      skipped: 0,
      marksScaled: 0,
      maxMarksScaled: 0,
    };

    const weight = resolveQuestionWeight(rule, item);
    const incorrectPenalty = isNatQuestion(item)
      ? (rule.natIncorrectPenaltyScaled ?? 0)
      : isMultiSelectQuestion({
            answerMatchMode: item.answerMatchMode,
            correctOptionIds: item.acceptedOptionIds,
          })
        ? (rule.multiSelectIncorrectPenaltyScaled ?? 0)
        : rule.incorrectPenaltyScaled;
    const marksScaled =
      weight *
      (item.status === 'correct'
        ? rule.correctAwardScaled
        : item.status === 'incorrect'
          ? incorrectPenalty === 0
            ? 0
            : -incorrectPenalty
          : rule.blankAwardScaled);
    entry.maxMarksScaled += weight * rule.correctAwardScaled;
    entry[item.status] += 1;
    entry.marksScaled += marksScaled;
    if (!entry.qualifyingOnly) {
      meritEarned += Math.max(marksScaled, 0);
      meritDeducted += Math.max(-marksScaled, 0);
    }
    sectionAccum.set(item.sectionId, entry);
    return { ...item, marksScaled };
  });

  const sectionScores: SectionScoreSummary[] = Array.from(
    sectionAccum.entries(),
  ).map(([sectionId, entry]) => ({
    sectionId,
    label: entry.label,
    qualifyingOnly: entry.qualifyingOnly,
    qualifyingStatus:
      entry.qualifyingOnly && entry.qualifyingThresholdScaled !== null
        ? entry.marksScaled >= entry.qualifyingThresholdScaled
          ? 'qualified'
          : 'not_qualified'
        : null,
    correct: entry.correct,
    incorrect: entry.incorrect,
    skipped: entry.skipped,
    marksScaled: entry.marksScaled,
    maxMarksScaled: entry.maxMarksScaled,
  }));

  const meritSections = sectionScores.filter((s) => !s.qualifyingOnly);
  const overallMarksScaled = meritSections.reduce(
    (sum, s) => sum + s.marksScaled,
    0,
  );
  const maxMarksScaled = meritSections.reduce(
    (sum, s) => sum + s.maxMarksScaled,
    0,
  );
  const rawMaxMarksScaled = sectionScores.reduce(
    (sum, s) => sum + s.maxMarksScaled,
    0,
  );
  const meritCorrect = meritSections.reduce((sum, s) => sum + s.correct, 0);
  const meritIncorrect = meritSections.reduce((sum, s) => sum + s.incorrect, 0);
  const meritSkipped = meritSections.reduce((sum, s) => sum + s.skipped, 0);

  const scale = rule.markingScale;
  const awardText = formatScaledMarks(rule.correctAwardScaled, scale);
  const penaltyText = formatScaledMarks(rule.incorrectPenaltyScaled, scale);
  const blankSign = rule.blankAwardScaled < 0 ? '−' : '+';
  const blankText = formatScaledMarks(Math.abs(rule.blankAwardScaled), scale);
  const totalText = formatScaledMarks(overallMarksScaled, scale);
  const markingBreakdown =
    rule.questionWeights ||
    rule.questionWeightRanges ||
    review.some(
      (item) =>
        isNatQuestion(item) ||
        isMultiSelectQuestion({
          answerMatchMode: item.answerMatchMode,
          correctOptionIds: item.acceptedOptionIds,
        }),
    )
      ? `Earned ${formatScaledMarks(meritEarned, scale)} − deducted ${formatScaledMarks(meritDeducted, scale)} = ${totalText} marks.`
      : `${meritCorrect} correct × ${awardText} − ${meritIncorrect} incorrect × ${penaltyText} ${blankSign} ${meritSkipped} skipped × ${blankText} = ${totalText} marks.`;

  return {
    ruleVersionId: rule.id,
    ruleLabel: `${rule.version}`,
    counts: graded.counts,
    markingScale: rule.markingScale,
    overallMarksScaled,
    maxMarksScaled,
    rawMaxMarksScaled,
    markingBreakdown,
    sectionScores,
    review,
    retryQuestionIds: graded.retryQuestionIds,
  };
}

export function buildGroupWindows(
  rule: ExamRuleVersion | null,
  startedAtMs: number,
): TimedGroupWindow[] {
  if (!rule?.timedGroups || rule.timedGroups.length === 0) return [];
  const sorted = [...rule.timedGroups].sort((a, b) => a.order - b.order);
  const windows: TimedGroupWindow[] = [];
  let cursor = startedAtMs;
  for (const group of sorted) {
    const opensAtMs = cursor;
    const closesAtMs = cursor + group.durationSeconds * 1000;
    windows.push({
      groupId: group.groupId,
      order: group.order,
      opensAtMs,
      closesAtMs,
      sectionIds: [...group.sectionIds],
    });
    cursor = closesAtMs;
  }
  return windows;
}

export function createMockTestAttemptStore(options?: { now?: () => number }) {
  const now = options?.now ?? (() => Date.now());
  const attempts = new Map<string, FrozenMockAttempt>();
  const acceptedAnswersByAttempt = new Map<
    string,
    Record<string, string | null>
  >();
  const results = new Map<string, ScoredMockResult>();

  return {
    startAttempt(input: {
      examKey: string;
      setSlug: string;
      title: string;
      questions: readonly StoredQuestionRecord[];
      rule: ExamRuleVersion | null;
      startedAtMs?: number;
      parentAttemptId?: string | null;
    }): FrozenMockAttempt {
      const startedAtMs = input.startedAtMs ?? now();
      const attemptId = randomUUID();
      const groupWindows = buildGroupWindows(input.rule, startedAtMs);
      const deadlineAtMs =
        groupWindows.length > 0
          ? groupWindows[groupWindows.length - 1].closesAtMs
          : input.rule && input.rule.overallDurationSeconds > 0
            ? startedAtMs + input.rule.overallDurationSeconds * 1000
            : null;

      const frozen: FrozenMockAttempt = {
        attemptId,
        examKey: input.examKey,
        setSlug: input.setSlug,
        title: input.title,
        questionIds: input.questions.map((q) => q.id),
        questions: [...input.questions],
        rule: input.rule,
        startedAtMs,
        deadlineAtMs,
        groupWindows,
        parentAttemptId: input.parentAttemptId ?? null,
      };
      attempts.set(attemptId, frozen);
      acceptedAnswersByAttempt.set(attemptId, {});
      return frozen;
    },

    getAttempt(attemptId: string): FrozenMockAttempt | null {
      return attempts.get(attemptId) ?? null;
    },

    getAcceptedAnswers(
      attemptId: string,
    ): Readonly<Record<string, string | null>> | null {
      const accepted = acceptedAnswersByAttempt.get(attemptId);
      return accepted ? { ...accepted } : null;
    },

    getFinalizedResult(attemptId: string): ScoredMockResult | null {
      return results.get(attemptId) ?? null;
    },

    saveAnswer(
      attemptId: string,
      questionId: string,
      optionId: string | null,
      saveOptions?: { atMs?: number },
    ): void {
      const attempt = attempts.get(attemptId);
      if (!attempt) {
        throw new MockTestValidationError(`Unknown attempt "${attemptId}".`);
      }
      if (results.has(attemptId)) {
        throw new MockTestValidationError(
          `Attempt "${attemptId}" has already been finalized.`,
        );
      }
      const question = attempt.questions.find((q) => q.id === questionId);
      if (!question) {
        throw new MockTestValidationError(
          `Question "${questionId}" does not belong to this attempt.`,
        );
      }
      if (
        optionId !== null &&
        !question.options.some((opt) => opt.id === optionId)
      ) {
        throw new MockTestValidationError(
          `Option "${optionId}" does not exist on question "${questionId}".`,
        );
      }

      const atMs = saveOptions?.atMs ?? now();
      if (attempt.groupWindows.length > 0) {
        const win = attempt.groupWindows.find((g) =>
          g.sectionIds.includes(question.sectionId),
        );
        if (win) {
          if (atMs < win.opensAtMs) {
            throw new MockTestValidationError(
              `Timed group "${win.groupId}" is not open yet.`,
            );
          }
          if (atMs >= win.closesAtMs) {
            throw new MockTestValidationError(
              `Timed group "${win.groupId}" is locked after its deadline.`,
            );
          }
        }
      } else if (attempt.deadlineAtMs !== null && atMs > attempt.deadlineAtMs) {
        throw new MockTestValidationError(
          'Submission deadline for this timed attempt has passed.',
        );
      }

      const accepted = acceptedAnswersByAttempt.get(attemptId) ?? {};
      accepted[questionId] = optionId;
      acceptedAnswersByAttempt.set(attemptId, accepted);
    },

    submitAttempt(
      attemptId: string,
      answers: Readonly<Record<string, string | null | undefined>>,
      submitOptions?: { submittedAtMs?: number },
    ): ScoredMockResult {
      const attempt = attempts.get(attemptId);
      if (!attempt) {
        throw new MockTestValidationError(`Unknown attempt "${attemptId}".`);
      }
      const existing = results.get(attemptId);
      if (existing) {
        return existing;
      }
      const submittedAtMs = submitOptions?.submittedAtMs ?? now();

      // For timed-group attempts, finalizing after the last deadline is allowed
      // and grades strictly from server-accepted answers saved before each group closed.
      if (
        attempt.groupWindows.length === 0 &&
        attempt.deadlineAtMs !== null &&
        submittedAtMs > attempt.deadlineAtMs
      ) {
        throw new MockTestValidationError(
          'Submission deadline for this timed attempt has passed.',
        );
      }

      let finalAnswers: Readonly<Record<string, string | null | undefined>> =
        answers;

      if (attempt.groupWindows.length > 0) {
        finalAnswers = { ...(acceptedAnswersByAttempt.get(attemptId) ?? {}) };
      }

      const scored = scoreQuestionsWithRule(
        attempt.questions,
        finalAnswers,
        attempt.rule,
      );
      results.set(attemptId, scored);
      return scored;
    },

    startRetryFromAttempt(
      priorAttemptId: string,
      options?: { startedAtMs?: number },
    ): FrozenMockAttempt {
      const priorAttempt = attempts.get(priorAttemptId);
      const priorResult = results.get(priorAttemptId);
      if (!priorAttempt || !priorResult) {
        throw new MockTestValidationError(
          `Cannot start retry: prior attempt "${priorAttemptId}" has not been submitted.`,
        );
      }
      const retrySet = new Set(priorResult.retryQuestionIds);
      const retryQuestions = priorAttempt.questions.filter((q) =>
        retrySet.has(q.id),
      );
      if (retryQuestions.length === 0) {
        throw new MockTestValidationError(
          'No incorrect or skipped questions to retry.',
        );
      }
      return this.startAttempt({
        examKey: priorAttempt.examKey,
        setSlug: priorAttempt.setSlug,
        title: `${priorAttempt.title} (Retry)`,
        questions: retryQuestions,
        rule: null,
        startedAtMs: options?.startedAtMs,
        parentAttemptId: priorAttemptId,
      });
    },
  };
}

type AttemptStore = ReturnType<typeof createMockTestAttemptStore>;

function isCompatibleAttemptStore(
  candidate: unknown,
): candidate is AttemptStore {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;
  return (
    typeof obj.startAttempt === 'function' &&
    typeof obj.getAttempt === 'function' &&
    typeof obj.getAcceptedAnswers === 'function' &&
    typeof obj.getFinalizedResult === 'function' &&
    typeof obj.saveAnswer === 'function' &&
    typeof obj.submitAttempt === 'function' &&
    typeof obj.startRetryFromAttempt === 'function'
  );
}

export function resolveLocalMockTestAttemptStore(holder: {
  __hodivoMockTestAttemptStore?: unknown;
}): AttemptStore {
  if (isCompatibleAttemptStore(holder.__hodivoMockTestAttemptStore)) {
    return holder.__hodivoMockTestAttemptStore;
  }
  const fresh = createMockTestAttemptStore();
  holder.__hodivoMockTestAttemptStore = fresh;
  return fresh;
}

/**
 * Local in-memory attempt store for the V0 preview.
 * Attached to globalThis so Next.js dev HMR preserves compatible active attempts;
 * recreates automatically if HMR leaves an older incompatible shape;
 * resets on full server restart.
 */
const globalAttemptStore = globalThis as typeof globalThis & {
  __hodivoMockTestAttemptStore?: unknown;
};
export const localMockTestAttemptStore =
  resolveLocalMockTestAttemptStore(globalAttemptStore);

const RULES_MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const CHECKED_IN_RULE_FILES = [
  'ssc-cgl-tier-2-paper-1-2024-v1.json',
  'gate-ee-latest-v1.json',
  'rrb-ntpc-graduate-cbt-1-2025-v1.json',
  'upsc-epfo-rt-2023-v1.json',
] as const;

function resolveRulesDir(): string {
  const cwdPath = path.resolve(process.cwd(), 'content/mock-tests/rules');
  if (fs.existsSync(cwdPath)) return cwdPath;
  return path.resolve(RULES_MODULE_DIR, '../../content/mock-tests/rules');
}

/**
 * Default local rule registry loaded from checked-in rule JSON files.
 * Source verification is separate from timed-mock launch readiness:
 * timed mocks stay disabled until verified question quotas and persistent
 * attempt storage are in place.
 */
export const defaultMockTestRuleRegistry = new MockTestRuleRegistry();
for (const fileName of CHECKED_IN_RULE_FILES) {
  const raw = fs.readFileSync(path.join(resolveRulesDir(), fileName), 'utf8');
  const rule = JSON.parse(raw) as ExamRuleVersion;
  defaultMockTestRuleRegistry.register(rule, { isCurrentPattern: true });
}

import { formatMarks } from '../mock-test-display.js';
import type { PrismaClient } from '../../../generated/prisma/index.js';
import {
  buildGroupWindows,
  type ExamRuleVersion,
  type TimedGroupWindow,
  defaultMockTestRuleRegistry,
} from '../mock-test-rules.js';
import { practicePace } from '../mock-practice.js';
import { newestFirst } from '../mock-practice-marks.js';
import type { MockTestAnswer } from '../mock-tests.js';
import type { DbMockTestStoredQuestion } from './snapshots.js';

export async function readSetRule(
  database: PrismaClient,
  ruleVersionId: string | null,
) {
  return ruleVersionId
    ? database.examRuleVersion.findUnique({
        where: { id: ruleVersionId },
        select: { config: true },
      })
    : null;
}

export function parseExamRule(
  row: { config: unknown } | null | undefined,
): ExamRuleVersion | null {
  if (!row || !row.config || typeof row.config !== 'object') return null;
  const cfg = row.config as ExamRuleVersion;
  if (!cfg.id || !Array.isArray(cfg.sections)) return null;
  return cfg;
}

/**
 * Seconds per question from the newest verified rule in the database. The rule
 * files answer when there is none, or it predates `totalQuestions`.
 */
export async function latestPaceSeconds(
  database: PrismaClient,
  examKey: string,
): Promise<number | null> {
  const rows = await database.examRuleVersion.findMany({
    where: { examKey, verificationStatus: 'verified' },
    select: { config: true },
  });
  const [newest] = rows
    .map(parseExamRule)
    .filter((rule): rule is ExamRuleVersion => rule !== null)
    .sort(newestFirst);
  return (
    practicePace(newest ?? null) ??
    practicePace(defaultMockTestRuleRegistry.latestVerified(examKey))
  );
}

export function filterOpenAnswers(
  snapshots: readonly DbMockTestStoredQuestion[],
  incoming: Readonly<Record<string, MockTestAnswer>>,
  groupWindows: readonly TimedGroupWindow[],
  atMs: number,
): Record<string, MockTestAnswer> {
  if (groupWindows.length === 0) return { ...incoming };
  const sectionByQuestionId = new Map(
    snapshots.map((q) => [q.id, q.sectionId]),
  );
  const filtered: Record<string, MockTestAnswer> = {};
  for (const [questionId, optionId] of Object.entries(incoming)) {
    const sectionId = sectionByQuestionId.get(questionId);
    if (!sectionId) continue;
    const win = groupWindows.find((g) => g.sectionIds.includes(sectionId));
    if (!win || (atMs >= win.opensAtMs && atMs < win.closesAtMs)) {
      filtered[questionId] = optionId;
    }
  }
  return filtered;
}

export function formatRuleMarkingLabel(
  rule: ExamRuleVersion | null,
): string | null {
  if (!rule) return null;
  const plus = formatMarks(rule.correctAwardScaled, rule.markingScale);
  const minus = formatMarks(rule.incorrectPenaltyScaled, rule.markingScale);
  const marks = `+${plus}/−${minus}`;
  const isWeighted = Boolean(rule.questionWeights || rule.questionWeightRanges);
  if (!isWeighted) {
    return marks;
  }
  const hasZeroNatOrMsqPenalty =
    rule.natIncorrectPenaltyScaled === 0 ||
    rule.multiSelectIncorrectPenaltyScaled === 0;
  const rangeWeights = rule.questionWeightRanges
    ? Array.from(new Set(rule.questionWeightRanges.map((r) => r.weight))).sort(
        (a, b) => a - b,
      )
    : [];
  const schemeParts: string[] = [];
  if (rangeWeights.length > 0) {
    schemeParts.push(`${rangeWeights.join('/')}-mark scheme`);
  }
  if (hasZeroNatOrMsqPenalty) {
    schemeParts.push('0 penalty for NAT/MSQ');
  }
  if (schemeParts.length > 0) {
    return `${marks} per mark of question weight (${schemeParts.join('; ')})`;
  }
  return `${marks} per mark of question weight`;
}

export function formatRulePreviewNote(rule: ExamRuleVersion | null): string {
  if (!rule) {
    return 'Untimed practice.';
  }
  if (rule.questionWeights || rule.questionWeightRanges) {
    if (
      rule.natIncorrectPenaltyScaled === 0 ||
      rule.multiSelectIncorrectPenaltyScaled === 0
    ) {
      return 'Timed practice with 1/2-mark question weighting (0 negative marking for NAT/MSQ).';
    }
    return 'Timed practice with marking weighted by question.';
  }
  return 'Timed paper with official marking rules and server-enforced section timers.';
}

export function attemptTiming(attempt: {
  ruleVersion: { config: unknown } | null;
  priorAttemptId: string | null;
  createdAt: Date;
  durationSeconds: number | null;
}) {
  const rule =
    attempt.priorAttemptId === null ? parseExamRule(attempt.ruleVersion) : null;
  const startedAtMs = attempt.createdAt.getTime();
  const groupWindows =
    attempt.durationSeconds == null ? buildGroupWindows(rule, startedAtMs) : [];
  const overallDurationSeconds =
    attempt.durationSeconds ?? rule?.overallDurationSeconds ?? null;
  const deadlineAtMs =
    groupWindows.at(-1)?.closesAtMs ??
    (overallDurationSeconds !== null && overallDurationSeconds > 0
      ? startedAtMs + overallDurationSeconds * 1000
      : null);
  return { rule, groupWindows, deadlineAtMs, overallDurationSeconds };
}

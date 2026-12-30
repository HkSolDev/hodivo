/** Validation and storage of exam scoring rules (`ExamRuleVersion`). */
import { isDeepStrictEqual } from 'node:util';
import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';
import { validateQuestionWeightRanges } from './mock-test-rules.js';
import { MockTestValidationError } from './mock-tests.js';

export interface RawExamRuleJson {
  id: string;
  examKey: string;
  stageId: string;
  paperTypeId: string;
  version: string;
  coveredCycles: number[];
  verificationStatus: string;
  sources?: unknown[];
  sections?: unknown[];
  [key: string]: unknown;
}

export class MockTestImportValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MockTestImportValidationError';
  }
}

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

const isPositiveSafeInteger = (value: unknown): boolean =>
  isNonNegativeSafeInteger(value) && value > 0;

export function isWeightedRule(rule: RawExamRuleJson): boolean {
  return (
    rule.questionWeights !== undefined ||
    rule.questionWeightRanges !== undefined
  );
}

/** The importers use one rule per exam: the first in file order. */
export function firstRulePerExam(
  rules: readonly RawExamRuleJson[],
): Map<string, RawExamRuleJson> {
  return new Map([...rules].reverse().map((rule) => [rule.examKey, rule]));
}

/** Checks that need no paper. Paper coverage is checked only when binding. */
export function assertStorableRule(rule: RawExamRuleJson): void {
  const invalid = [
    [
      'coveredCycles',
      Array.isArray(rule.coveredCycles) && rule.coveredCycles.length > 0,
    ],
    [
      'sections',
      Array.isArray(rule.sections) &&
        rule.sections.length > 0 &&
        rule.sections.every(
          (section) =>
            isPlainObject(section) &&
            typeof section.sectionId === 'string' &&
            isNonNegativeSafeInteger(section.questionQuota),
        ),
    ],
    ['markingScale', isPositiveSafeInteger(rule.markingScale)],
    ['correctAwardScaled', isPositiveSafeInteger(rule.correctAwardScaled)],
    [
      'incorrectPenaltyScaled',
      isNonNegativeSafeInteger(rule.incorrectPenaltyScaled),
    ],
    ['blankAwardScaled', Number.isSafeInteger(rule.blankAwardScaled)],
    [
      'NAT incorrect penalty',
      rule.natIncorrectPenaltyScaled === undefined ||
        isNonNegativeSafeInteger(rule.natIncorrectPenaltyScaled),
    ],
    [
      'multiple-select penalty',
      rule.multiSelectIncorrectPenaltyScaled === undefined ||
        isNonNegativeSafeInteger(rule.multiSelectIncorrectPenaltyScaled),
    ],
    [
      'overallDurationSeconds',
      isPositiveSafeInteger(rule.overallDurationSeconds) ||
        (!isWeightedRule(rule) && rule.overallDurationSeconds == null),
    ],
    [
      'questionWeights',
      rule.questionWeights === undefined ||
        (isPlainObject(rule.questionWeights) &&
          Object.keys(rule.questionWeights).length > 0 &&
          Object.values(rule.questionWeights).every(isPositiveSafeInteger)),
    ],
  ].find(([, valid]) => !valid);
  if (invalid) {
    throw new MockTestImportValidationError(
      `Invalid exam rule: ${String(invalid[0])}.`,
    );
  }
  try {
    validateQuestionWeightRanges(rule);
  } catch (error) {
    if (!(error instanceof MockTestValidationError)) throw error;
    throw new MockTestImportValidationError(error.message);
  }
}

// totalQuestions only sets practice pace (read from the rule files), so rows
// stored before it existed still match.
function scoringConfig(config: Record<string, unknown>) {
  return { ...config, totalQuestions: undefined };
}

/**
 * Stores a rule once. Rows cannot be replaced, so a broken one is refused here.
 * Call inside `runRuleTransaction`, which handles concurrent first imports.
 */
export async function ensureExamRule(
  tx: Prisma.TransactionClient,
  rule: RawExamRuleJson,
): Promise<void> {
  assertStorableRule(rule);
  const existingRule = await tx.examRuleVersion.findUnique({
    where: { id: rule.id },
    select: { id: true, config: true },
  });
  if (existingRule) {
    const stored = existingRule.config;
    if (
      isPlainObject(stored) &&
      (stored.questionWeights !== undefined ||
        rule.questionWeights !== undefined ||
        stored.questionWeightRanges !== undefined ||
        rule.questionWeightRanges !== undefined ||
        stored.multiSelectIncorrectPenaltyScaled !== undefined ||
        rule.multiSelectIncorrectPenaltyScaled !== undefined ||
        stored.natIncorrectPenaltyScaled !== undefined ||
        rule.natIncorrectPenaltyScaled !== undefined) &&
      !isDeepStrictEqual(scoringConfig(stored), scoringConfig(rule))
    ) {
      throw new MockTestImportValidationError(
        'Scoring rule versions are immutable. Use a new rule ID.',
      );
    }
    return;
  }

  const scope = {
    examKey: rule.examKey,
    tierSlug: rule.stageId,
    paperSlug: rule.paperTypeId,
  };
  const latest = await tx.examRuleVersion.findFirst({
    where: scope,
    orderBy: { version: 'desc' },
    select: { version: true },
  });
  await tx.examRuleVersion.create({
    data: {
      id: rule.id,
      ...scope,
      version: (latest?.version ?? 0) + 1,
      coveredCycles: rule.coveredCycles,
      verificationStatus: rule.verificationStatus,
      officialSources: (rule.sources ?? []) as Prisma.InputJsonValue,
      config: rule as unknown as Prisma.InputJsonValue,
      isPublished: rule.verificationStatus === 'verified',
    },
  });
}

const isRuleConflict = (error: unknown): boolean =>
  isPlainObject(error) &&
  error.code === 'P2002' &&
  isPlainObject(error.meta) &&
  error.meta.modelName === 'ExamRuleVersion';

/**
 * A transaction that may store rules. Another import can take the same rule id
 * or version first; the retry then reads and rechecks the stored row.
 */
export async function runRuleTransaction<T>(
  database: PrismaClient,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { maxWait?: number; timeout?: number },
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await database.$transaction(work, options);
    } catch (error) {
      if (attempt >= 5 || !isRuleConflict(error)) throw error;
    }
  }
}

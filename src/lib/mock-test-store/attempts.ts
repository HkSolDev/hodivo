import type { Prisma, PrismaClient } from '../../../generated/prisma/index.js';
import { publishPendingOutbox } from '../sync-outbox.js';
import { defaultMockTestRuleRegistry } from '../mock-test-rules.js';
import {
  MISTAKES_SLUG,
  PRACTICE_SLUG,
  cleanQuestionSeconds,
  practicePace,
} from '../mock-practice.js';
import {
  formatMockTestLabel,
  type MockTestAnswer,
  type MockTestGradeResult,
} from '../mock-tests.js';
import type { OpenSetFilter } from '../mock-history.js';
import { examProgress, historyRows } from './history.js';
import { examMetadata } from './metadata.js';
import {
  toSanitizedQuestion,
  type DbMockTestStoredQuestion,
} from './snapshots.js';
import { attemptTiming } from './rules.js';

export function readMarkedQuestionIds(
  value: Prisma.JsonValue | null | undefined,
): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === 'string');
}

export function readQuestionSeconds(
  value: Prisma.JsonValue | null | undefined,
): Record<string, number> | null {
  const seconds = cleanQuestionSeconds(value);
  return Object.keys(seconds).length > 0 ? seconds : null;
}

export function publishAttempts(database: PrismaClient) {
  return publishPendingOutbox({
    database,
    entityTypes: ['MOCK_TEST_ATTEMPT'],
  }).catch(() => undefined);
}

export async function findOwnedAttempt(
  database: Prisma.TransactionClient,
  input: { attemptId: string; ownerToken: string; examKey: string },
) {
  const attempt = await database.mockTestAttempt.findUnique({
    where: { id: input.attemptId },
    include: { set: true, ruleVersion: true },
  });
  if (
    !attempt ||
    attempt.ownerToken !== input.ownerToken ||
    attempt.set.examKey !== input.examKey
  )
    return null;
  return attempt;
}

export async function getAttemptForOwner(
  database: PrismaClient,
  attemptId: string,
  ownerToken: string,
) {
  const attempt = await database.mockTestAttempt.findUnique({
    where: { id: attemptId },
    include: { set: true },
  });
  if (!attempt || attempt.ownerToken !== ownerToken) return null;
  return attempt;
}

function sectionNames(sectionIds: readonly string[]) {
  return [...new Set(sectionIds.map(formatMockTestLabel))].sort().join(', ');
}

/** The kind of attempt shown on its history card. A retry wins over the rest. */
export function attemptTypeLabel({
  practiceSlug,
  isRetry,
  sectionIds,
}: {
  practiceSlug: string | null;
  isRetry: boolean;
  sectionIds: readonly string[];
}) {
  if (isRetry) return 'Retry';
  if (practiceSlug === MISTAKES_SLUG) return 'Mistakes';
  return practiceSlug ? `Section: ${sectionNames(sectionIds)}` : 'Full paper';
}

export function practiceTitle(
  examKey: string,
  slug: string,
  questions: readonly { sectionId: string }[],
) {
  const examName = examMetadata(examKey).examName;
  const count = questions.length;
  const label =
    slug === MISTAKES_SLUG
      ? 'Mistakes'
      : slug === PRACTICE_SLUG
        ? sectionNames(questions.map((q) => q.sectionId))
        : formatMockTestLabel(
            slug.startsWith('section-')
              ? slug.slice('section-'.length)
              : slug.slice(slug.indexOf('--') + 2),
          );
  return `${examName} · ${label} (${count} ${count === 1 ? 'question' : 'questions'})`;
}

export function attemptSet({
  set,
  practiceSlug,
  questionSnapshots,
}: {
  set: { examKey: string; setSlug: string; title: string };
  practiceSlug: string | null;
  questionSnapshots: Prisma.JsonValue;
}) {
  const { examKey, setSlug, title } = set;
  return practiceSlug
    ? {
        examKey,
        setSlug: practiceSlug,
        title: practiceTitle(
          examKey,
          practiceSlug,
          questionSnapshots as unknown as DbMockTestStoredQuestion[],
        ),
      }
    : { examKey, setSlug, title };
}

export function attemptQueries(database: PrismaClient, now: () => number) {
  return {
    getProgress(ownerToken: string) {
      return examProgress(database, ownerToken);
    },
    async listAttempts(ownerToken: string, open?: OpenSetFilter) {
      const attempts = await historyRows(database, ownerToken, open);
      return attempts.map(
        ({
          id,
          status,
          updatedAt,
          score,
          practiceSlug,
          sectionIds,
          isRetry,
          ...set
        }) => ({
          id,
          status,
          updatedAt,
          score,
          examName: examMetadata(set.examKey).examName,
          typeLabel: attemptTypeLabel({ practiceSlug, isRetry, sectionIds }),
          set: attemptSet({
            set,
            practiceSlug,
            questionSnapshots: sectionIds.map((sectionId) => ({ sectionId })),
          }),
        }),
      );
    },
    async resumeAttempt(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
    }) {
      const attempt = await findOwnedAttempt(database, input);
      if (!attempt) return null;
      const snapshots =
        attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[];
      const { groupWindows, deadlineAtMs, overallDurationSeconds } =
        attemptTiming(attempt);
      const questionSeconds = readQuestionSeconds(attempt.questionSeconds);
      const rawResult =
        attempt.status === 'finalized'
          ? (attempt.result as MockTestGradeResult | null)
          : null;
      return {
        attemptId: attempt.id,
        ...attemptSet(attempt),
        isRetry: Boolean(attempt.priorAttemptId),
        questionCount: snapshots.length,
        durationSeconds: overallDurationSeconds,
        paceAvailable:
          practicePace(
            defaultMockTestRuleRegistry.latestVerified(input.examKey),
          ) !== null,
        questionIds: attempt.questionIds as string[],
        questions: snapshots.map(toSanitizedQuestion),
        selections: attempt.selections as Record<string, MockTestAnswer>,
        markedQuestionIds: readMarkedQuestionIds(attempt.markedQuestionIds),
        questionSeconds,
        status: attempt.status,
        result:
          rawResult && questionSeconds
            ? { ...rawResult, questionSeconds }
            : rawResult,
        groupWindows,
        deadlineAtMs,
        serverNowMs: now(),
        overallDurationSeconds,
      };
    },

    getAttemptForOwner(attemptId: string, ownerToken: string) {
      return getAttemptForOwner(database, attemptId, ownerToken);
    },
  };
}

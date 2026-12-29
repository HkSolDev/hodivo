import type { Prisma, PrismaClient } from '../../../generated/prisma/index.js';
import { publishPendingOutbox } from '../sync-outbox.js';
import { defaultMockTestRuleRegistry } from '../mock-test-rules.js';
import {
  MISTAKES_SLUG,
  PRACTICE_SLUG,
  practicePace,
} from '../mock-practice.js';
import {
  formatMockTestLabel,
  type MockTestAnswer,
  type MockTestGradeResult,
} from '../mock-tests.js';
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
        ? [...new Set(questions.map((q) => formatMockTestLabel(q.sectionId)))]
            .sort()
            .join(', ')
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
    async listAttempts(ownerToken: string) {
      const attempts = await database.mockTestAttempt.findMany({
        where: { ownerToken },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: 50,
        select: {
          id: true,
          status: true,
          updatedAt: true,
          practiceSlug: true,
          set: { select: { examKey: true, setSlug: true, title: true } },
        },
      });
      // Snapshots are large; only practice sessions need them for their title.
      const practice = attempts.filter((a) => a.practiceSlug);
      const snapshots = new Map(
        practice.length
          ? (
              await database.mockTestAttempt.findMany({
                where: { id: { in: practice.map((a) => a.id) } },
                select: { id: true, questionSnapshots: true },
              })
            ).map((row) => [row.id, row.questionSnapshots])
          : [],
      );
      return attempts.map(({ id, status, updatedAt, ...attempt }) => ({
        id,
        status,
        updatedAt,
        examName: examMetadata(attempt.set.examKey).examName,
        set: attemptSet({
          ...attempt,
          questionSnapshots: snapshots.get(id) ?? [],
        }),
      }));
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
        status: attempt.status,
        result:
          attempt.status === 'finalized'
            ? (attempt.result as MockTestGradeResult | null)
            : null,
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

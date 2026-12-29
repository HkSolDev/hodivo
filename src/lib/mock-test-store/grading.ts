import type { Prisma, PrismaClient } from '../../../generated/prisma/index.js';
import { recordSyncOutbox } from '../sync-outbox.js';
import { scoreQuestionsWithRule } from '../mock-test-rules.js';
import { sectionAccuracy } from '../mock-practice.js';
import {
  gradeQuestionList,
  MockTestValidationError,
  validateMockTestAnswer,
  type MockTestAnswer,
  type MockTestGradeResult,
} from '../mock-tests.js';
import {
  attemptSet,
  findOwnedAttempt,
  publishAttempts,
  readMarkedQuestionIds,
} from './attempts.js';
import { attemptTiming, filterOpenAnswers } from './rules.js';
import type { DbMockTestStoredQuestion } from './snapshots.js';

function assertQuestionOpen(
  attempt: Parameters<typeof attemptTiming>[0],
  question: DbMockTestStoredQuestion,
  atMs: number,
) {
  const { groupWindows, deadlineAtMs } = attemptTiming(attempt);
  if (groupWindows.length > 0) {
    const win = groupWindows.find((g) =>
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
  } else if (deadlineAtMs !== null && atMs > deadlineAtMs) {
    throw new MockTestValidationError(
      'Submission deadline for this timed attempt has passed.',
    );
  }
}

async function requireEditableQuestion(
  tx: Prisma.TransactionClient,
  input: {
    attemptId: string;
    ownerToken: string;
    examKey: string;
    questionId: string;
  },
  atMs: number,
) {
  const attempt = await findOwnedAttempt(tx, input);
  if (!attempt) return null;
  if (attempt.status !== 'in_progress') {
    throw new MockTestValidationError(
      `Attempt "${attempt.id}" has already been finalized.`,
    );
  }
  const snapshots =
    attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[];
  const question = snapshots.find((q) => q.id === input.questionId);
  if (!question) {
    throw new MockTestValidationError(
      `Question "${input.questionId}" does not belong to this attempt.`,
    );
  }
  assertQuestionOpen(attempt, question, atMs);
  return { attempt, snapshots, question };
}

export function attemptGrading(database: PrismaClient, now: () => number) {
  return {
    async saveAnswer(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
      questionId: string;
      optionId: MockTestAnswer;
    }): Promise<{
      acceptedAnswers: Record<string, MockTestAnswer>;
      serverNowMs: number;
    } | null> {
      const atMs = now();
      const result = await database.$transaction(async (tx) => {
        const editable = await requireEditableQuestion(tx, input, atMs);
        if (!editable) return null;
        const { attempt, question } = editable;
        validateMockTestAnswer(question, input.optionId);

        const acceptedAnswers: Record<string, MockTestAnswer> = {
          ...(attempt.selections as Record<string, MockTestAnswer>),
          [input.questionId]: input.optionId,
        };
        const updated = await tx.mockTestAttempt.updateMany({
          where: { id: attempt.id, status: 'in_progress' },
          data: { selections: acceptedAnswers },
        });
        if (!updated.count) return null;
        await recordSyncOutbox(tx, 'MOCK_TEST_ATTEMPT', attempt.id);
        return { acceptedAnswers, serverNowMs: atMs };
      });
      if (result) await publishAttempts(database);
      return result;
    },
    async saveMark(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
      questionId: string;
      marked: boolean;
    }): Promise<{
      markedQuestionIds: string[];
      serverNowMs: number;
    } | null> {
      const atMs = now();
      const result = await database.$transaction(async (tx) => {
        // Lock before reading the JSON array so concurrent marks build on the latest save.
        const rows = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "MockTestAttempt"
          WHERE id = ${input.attemptId} AND "ownerToken" = ${input.ownerToken}
          FOR UPDATE
        `;
        if (!rows.length) return null;
        const editable = await requireEditableQuestion(tx, input, atMs);
        if (!editable) return null;
        const { attempt, snapshots } = editable;
        const markedSet = new Set(
          readMarkedQuestionIds(attempt.markedQuestionIds),
        );
        if (input.marked) markedSet.add(input.questionId);
        else markedSet.delete(input.questionId);
        const markedQuestionIds = snapshots
          .map((q) => q.id)
          .filter((id) => markedSet.has(id));
        const updated = await tx.mockTestAttempt.updateMany({
          where: { id: attempt.id, status: 'in_progress' },
          data: { markedQuestionIds },
        });
        if (!updated.count) return null;
        await recordSyncOutbox(tx, 'MOCK_TEST_ATTEMPT', attempt.id);
        return { markedQuestionIds, serverNowMs: atMs };
      });
      if (result) await publishAttempts(database);
      return result;
    },
    async submitAttempt(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
      setSlug: string;
      answers: Record<string, MockTestAnswer>;
    }): Promise<MockTestGradeResult | null> {
      const attempt = await findOwnedAttempt(database, input);
      if (!attempt) return null;

      if (attempt.status === 'finalized' && attempt.result) {
        return attempt.result as unknown as MockTestGradeResult;
      }

      const snapshots =
        attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[];
      const { rule, groupWindows, deadlineAtMs } = attemptTiming(attempt);
      const storedSelections =
        (attempt.selections as Record<string, MockTestAnswer>) ?? {};
      const atMs = now();
      const allowIncomingOverall =
        groupWindows.length > 0 ||
        deadlineAtMs === null ||
        atMs <= deadlineAtMs + 5000;
      const openIncoming = allowIncomingOverall
        ? filterOpenAnswers(snapshots, input.answers, groupWindows, atMs)
        : {};
      const finalAnswers: Record<string, MockTestAnswer> = {
        ...storedSelections,
        ...openIncoming,
      };

      const graded = rule
        ? scoreQuestionsWithRule(snapshots, finalAnswers, rule)
        : gradeQuestionList(snapshots, finalAnswers);
      const result: MockTestGradeResult = {
        ...attemptSet(attempt),
        ...graded,
        sectionCounts: sectionAccuracy(graded.review),
      };

      const updated = await database.$transaction(async (tx) => {
        const mutation = await tx.mockTestAttempt.updateMany({
          where: {
            id: attempt.id,
            status: 'in_progress',
          },
          data: {
            status: 'finalized',
            selections: finalAnswers,
            result: result as unknown as Prisma.InputJsonValue,
            finalizedAt: new Date(),
          },
        });

        if (mutation.count)
          await recordSyncOutbox(tx, 'MOCK_TEST_ATTEMPT', attempt.id);
        return mutation;
      });
      if (updated.count) await publishAttempts(database);

      if (updated.count === 0) {
        const refetched = await database.mockTestAttempt.findUnique({
          where: { id: attempt.id },
        });
        if (refetched?.result) {
          return refetched.result as unknown as MockTestGradeResult;
        }
      }

      return result;
    },
  };
}

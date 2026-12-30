import type { Prisma, PrismaClient } from '../../../generated/prisma/index.js';
import { recordSyncOutbox } from '../sync-outbox.js';
import { scoreQuestionsWithRule } from '../mock-test-rules.js';
import {
  cleanQuestionSeconds,
  mergeQuestionSeconds,
  sectionAccuracy,
} from '../mock-practice.js';
import { practiceMarks } from '../mock-practice-marks.js';
import { readBlockSubjects } from '../mock-exam-fields.js';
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
  readQuestionSeconds,
} from './attempts.js';
import {
  attemptTiming,
  coveringRule,
  filterOpenAnswers,
  parseExamRule,
} from './rules.js';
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

async function lockOwnedAttempt(
  tx: Prisma.TransactionClient,
  attemptId: string,
  ownerToken: string,
): Promise<boolean> {
  // Lock before reading JSON columns so concurrent answer, mark and submit writes keep all fields.
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "MockTestAttempt"
    WHERE id = ${attemptId} AND "ownerToken" = ${ownerToken}
    FOR UPDATE
  `;
  return rows.length > 0;
}

function mergeStoredQuestionSeconds(
  stored: Prisma.JsonValue | null | undefined,
  snapshots: readonly DbMockTestStoredQuestion[],
  incoming: unknown,
): Record<string, number> | undefined {
  const known = cleanQuestionSeconds(
    incoming,
    new Set(snapshots.map((q) => q.id)),
  );
  if (Object.keys(known).length === 0) return undefined;
  return mergeQuestionSeconds(readQuestionSeconds(stored), known);
}

async function gradeWithExamRule(
  tx: Prisma.TransactionClient,
  attempt: {
    set: { examKey: string };
    ruleVersion?: { config: unknown } | null;
  },
  snapshots: readonly DbMockTestStoredQuestion[],
  answers: Record<string, MockTestAnswer>,
) {
  // A retry keeps the rule of the paper it came from, if that rule covers it.
  const rows =
    attempt.ruleVersion && coveringRule(attempt.ruleVersion, snapshots)
      ? [attempt.ruleVersion]
      : await tx.examRuleVersion.findMany({
          where: {
            examKey: attempt.set.examKey,
            verificationStatus: 'verified',
          },
          select: { config: true },
        });
  const byNumber = rows.some((row) =>
    Boolean(parseExamRule(row)?.questionWeightRanges),
  );
  const paperRows = byNumber
    ? await tx.mockQuestion.findMany({
        where: {
          sourcePaperId: { in: snapshots.map((q) => q.sourcePaperId) },
        },
        select: { id: true, section: true, sourceQuestionNumber: true },
      })
    : undefined;
  const paperQuestions = paperRows?.map(({ section, ...row }) => ({
    ...row,
    sectionId: section,
  }));
  const exam = await tx.mockTestExam.findUnique({
    where: { examKey: attempt.set.examKey },
    select: { blockSubjects: true },
  });
  return practiceMarks(
    snapshots,
    answers,
    rows,
    paperQuestions,
    readBlockSubjects(exam?.blockSubjects),
  );
}

export function attemptGrading(database: PrismaClient, now: () => number) {
  return {
    async saveAnswer(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
      questionId: string;
      optionId: MockTestAnswer;
      questionSeconds?: unknown;
    }): Promise<{
      acceptedAnswers: Record<string, MockTestAnswer>;
      serverNowMs: number;
    } | null> {
      const atMs = now();
      const result = await database.$transaction(async (tx) => {
        if (!(await lockOwnedAttempt(tx, input.attemptId, input.ownerToken))) {
          return null;
        }
        const editable = await requireEditableQuestion(tx, input, atMs);
        if (!editable) return null;
        const { attempt, snapshots, question } = editable;
        validateMockTestAnswer(question, input.optionId);
        const questionSeconds = mergeStoredQuestionSeconds(
          attempt.questionSeconds,
          snapshots,
          input.questionSeconds,
        );

        const acceptedAnswers: Record<string, MockTestAnswer> = {
          ...(attempt.selections as Record<string, MockTestAnswer>),
          [input.questionId]: input.optionId,
        };
        const updated = await tx.mockTestAttempt.updateMany({
          where: { id: attempt.id, status: 'in_progress' },
          data: {
            selections: acceptedAnswers,
            ...(questionSeconds ? { questionSeconds } : {}),
          },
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
      questionSeconds?: unknown;
    }): Promise<{
      markedQuestionIds: string[];
      serverNowMs: number;
    } | null> {
      const atMs = now();
      const result = await database.$transaction(async (tx) => {
        if (!(await lockOwnedAttempt(tx, input.attemptId, input.ownerToken))) {
          return null;
        }
        const editable = await requireEditableQuestion(tx, input, atMs);
        if (!editable) return null;
        const { attempt, snapshots } = editable;
        const questionSeconds = mergeStoredQuestionSeconds(
          attempt.questionSeconds,
          snapshots,
          input.questionSeconds,
        );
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
          data: {
            markedQuestionIds,
            ...(questionSeconds ? { questionSeconds } : {}),
          },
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
      questionSeconds?: unknown;
    }): Promise<MockTestGradeResult | null> {
      const atMs = now();
      const outcome = await database.$transaction(async (tx) => {
        if (!(await lockOwnedAttempt(tx, input.attemptId, input.ownerToken))) {
          return null;
        }
        const attempt = await findOwnedAttempt(tx, input);
        if (!attempt) return null;

        const snapshots =
          attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[];
        const storedSeconds = readQuestionSeconds(attempt.questionSeconds);

        if (attempt.status === 'finalized' && attempt.result) {
          const existing = attempt.result as unknown as MockTestGradeResult;
          return {
            mutated: false,
            result: storedSeconds
              ? { ...existing, questionSeconds: storedSeconds }
              : existing,
          };
        }

        const { rule, groupWindows, deadlineAtMs } = attemptTiming(attempt);
        const storedSelections =
          (attempt.selections as Record<string, MockTestAnswer>) ?? {};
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
        const mergedSeconds = allowIncomingOverall
          ? mergeStoredQuestionSeconds(
              attempt.questionSeconds,
              snapshots,
              input.questionSeconds,
            )
          : undefined;
        const finalQuestionSeconds = mergedSeconds ?? storedSeconds;

        const graded = rule
          ? scoreQuestionsWithRule(snapshots, finalAnswers, rule)
          : ((await gradeWithExamRule(tx, attempt, snapshots, finalAnswers)) ??
            gradeQuestionList(snapshots, finalAnswers));
        const result: MockTestGradeResult = {
          ...attemptSet(attempt),
          ...graded,
          sectionCounts: sectionAccuracy(graded.review),
        };

        const mutation = await tx.mockTestAttempt.updateMany({
          where: {
            id: attempt.id,
            status: 'in_progress',
          },
          data: {
            status: 'finalized',
            selections: finalAnswers,
            ...(mergedSeconds ? { questionSeconds: mergedSeconds } : {}),
            result: result as unknown as Prisma.InputJsonValue,
            finalizedAt: new Date(),
          },
        });

        if (mutation.count) {
          await recordSyncOutbox(tx, 'MOCK_TEST_ATTEMPT', attempt.id);
        }
        return {
          mutated: mutation.count > 0,
          result: finalQuestionSeconds
            ? { ...result, questionSeconds: finalQuestionSeconds }
            : result,
        };
      });

      if (!outcome) return null;
      if (outcome.mutated) await publishAttempts(database);
      return outcome.result;
    },
  };
}

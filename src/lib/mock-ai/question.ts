import { createHash } from 'node:crypto';
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { findOwnedAttempt } from '../mock-test-store/attempts.js';
import type { DbMockTestStoredQuestion } from '../mock-test-store/snapshots.js';
import type { MockTestAnswer } from '../mock-tests.js';

export type ReviewInput = {
  examKey: string;
  attemptId: string;
  authUserId: string;
  questionId: string;
};

export type ReviewedQuestion = {
  question: DbMockTestStoredQuestion;
  fingerprint: string;
  picked: MockTestAnswer | undefined;
};

/** Changes when anything that could change the right explanation changes. */
export function questionFingerprint(q: DbMockTestStoredQuestion): string {
  const parts = [
    q.prompt,
    q.questionType,
    q.diagramUrl ?? null,
    q.diagramSvg ?? null,
    q.options.map((o) => [o.id, o.text, o.diagramUrl, o.diagramSvg]),
    q.correctOptionId,
    [...(q.correctOptionIds ?? [])].sort(),
    q.answerMatchMode ?? null,
    q.natMin ?? null,
    q.natMax ?? null,
  ];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export const hasDiagram = (q: DbMockTestStoredQuestion) =>
  [q, ...q.options].some((part) => part.diagramUrl || part.diagramSvg);

/**
 * A question from the student's own submitted test, and nothing else: an
 * explanation gives the answer away.
 */
export async function findReviewedQuestion(
  replica: PrismaClient,
  { examKey, attemptId, authUserId, questionId }: ReviewInput,
): Promise<ReviewedQuestion | null> {
  const attempt = await findOwnedAttempt(replica, {
    examKey,
    attemptId,
    ownerToken: `user:${authUserId}`,
  });
  if (attempt?.status !== 'finalized') return null;
  const question = (
    attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[]
  ).find((q) => q.id === questionId);
  if (!question) return null;
  return {
    question,
    fingerprint: questionFingerprint(question),
    picked: (attempt.selections as Record<string, MockTestAnswer>)[questionId],
  };
}

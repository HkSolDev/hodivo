import { NextResponse } from 'next/server';
import { getStoredQuestionsForSet } from '../../../../../src/lib/mock-tests';
import { localMockTestAttemptStore } from '../../../../../src/lib/mock-test-rules';

const SLUG_PATTERN = /^[a-z0-9-]{1,120}$/;

export async function POST(
  _request: Request,
  context: { params: Promise<{ examKey: string; setSlug: string }> },
) {
  const { examKey, setSlug } = await context.params;
  if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
    return NextResponse.json(
      { error: 'Mock test not found.' },
      { status: 404 },
    );
  }

  const stored = getStoredQuestionsForSet(examKey, setSlug);
  if (!stored) {
    return NextResponse.json(
      { error: 'Mock test not found.' },
      { status: 404 },
    );
  }

  const attempt = localMockTestAttemptStore.startAttempt({
    examKey,
    setSlug,
    title: stored.title,
    questions: stored.questions,
    rule: null,
  });

  return NextResponse.json(
    {
      attemptId: attempt.attemptId,
      questionIds: attempt.questionIds,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}

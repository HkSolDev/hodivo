import { NextResponse } from 'next/server';
import { MockTestValidationError } from '../../../../src/lib/mock-tests';
import { localMockTestAttemptStore } from '../../../../src/lib/mock-test-rules';
import { TIMED_DEMO_SET_SLUG } from '../../../../src/lib/mock-test-timed-demo';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 },
    );
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json(
      { error: 'Expected attemptId, questionId, and optionId.' },
      { status: 400 },
    );
  }

  const record = body as Record<string, unknown>;
  const attemptId = record.attemptId;
  const questionId = record.questionId;
  const optionId = record.optionId;

  if (
    typeof attemptId !== 'string' ||
    typeof questionId !== 'string' ||
    (optionId !== null && typeof optionId !== 'string')
  ) {
    return NextResponse.json(
      {
        error: 'Expected attemptId, questionId, and optionId (string or null).',
      },
      { status: 400 },
    );
  }

  const attempt = localMockTestAttemptStore.getAttempt(attemptId);
  if (!attempt || attempt.setSlug !== TIMED_DEMO_SET_SLUG) {
    return NextResponse.json(
      { error: 'Timed demo attempt not found or expired.' },
      { status: 404 },
    );
  }

  const serverNowMs = Date.now();
  try {
    localMockTestAttemptStore.saveAnswer(attemptId, questionId, optionId, {
      atMs: serverNowMs,
    });
    return NextResponse.json(
      {
        saved: true,
        acceptedAnswers:
          localMockTestAttemptStore.getAcceptedAnswers(attemptId) ?? {},
        serverNowMs,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof MockTestValidationError) {
      return NextResponse.json(
        {
          error: error.message,
          acceptedAnswers:
            localMockTestAttemptStore.getAcceptedAnswers(attemptId) ?? {},
          serverNowMs,
        },
        { status: 409 },
      );
    }
    throw error;
  }
}

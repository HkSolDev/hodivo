import { NextResponse } from 'next/server';
import { localMockTestAttemptStore } from '../../../../src/lib/mock-test-rules';
import {
  TIMED_DEMO_SET_SLUG,
  buildTimedDemoClientSet,
} from '../../../../src/lib/mock-test-timed-demo';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const attemptId = url.searchParams.get('attemptId');
  if (!attemptId) {
    return NextResponse.json(
      { error: 'Missing attemptId query parameter.' },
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

  const finalized = localMockTestAttemptStore.getFinalizedResult(attemptId);
  return NextResponse.json(
    {
      attemptId: attempt.attemptId,
      set: buildTimedDemoClientSet(attempt),
      groupWindows: attempt.groupWindows,
      acceptedAnswers:
        localMockTestAttemptStore.getAcceptedAnswers(attemptId) ?? {},
      serverNowMs: Date.now(),
      result: finalized
        ? {
            attemptId: attempt.attemptId,
            examKey: attempt.examKey,
            setSlug: attempt.setSlug,
            title: attempt.title,
            ...finalized,
          }
        : null,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}

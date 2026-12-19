import { NextResponse } from 'next/server';
import { localMockTestAttemptStore } from '../../../../src/lib/mock-test-rules';
import {
  TIMED_DEMO_EXAM_KEY,
  TIMED_DEMO_QUESTIONS,
  TIMED_DEMO_RULE,
  TIMED_DEMO_SET_SLUG,
  TIMED_DEMO_TITLE,
  buildTimedDemoClientSet,
} from '../../../../src/lib/mock-test-timed-demo';

export async function POST() {
  const serverNowMs = Date.now();
  const attempt = localMockTestAttemptStore.startAttempt({
    examKey: TIMED_DEMO_EXAM_KEY,
    setSlug: TIMED_DEMO_SET_SLUG,
    title: TIMED_DEMO_TITLE,
    questions: TIMED_DEMO_QUESTIONS,
    rule: TIMED_DEMO_RULE,
    startedAtMs: serverNowMs,
  });

  return NextResponse.json(
    {
      attemptId: attempt.attemptId,
      set: buildTimedDemoClientSet(attempt),
      groupWindows: attempt.groupWindows,
      acceptedAnswers:
        localMockTestAttemptStore.getAcceptedAnswers(attempt.attemptId) ?? {},
      serverNowMs,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}

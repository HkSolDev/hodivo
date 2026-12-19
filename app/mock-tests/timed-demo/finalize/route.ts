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

  const attemptId =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>).attemptId
      : undefined;

  if (typeof attemptId !== 'string' || attemptId.length === 0) {
    return NextResponse.json({ error: 'Expected attemptId.' }, { status: 400 });
  }

  const attempt = localMockTestAttemptStore.getAttempt(attemptId);
  if (!attempt || attempt.setSlug !== TIMED_DEMO_SET_SLUG) {
    return NextResponse.json(
      { error: 'Timed demo attempt not found or expired.' },
      { status: 404 },
    );
  }

  try {
    const scored = localMockTestAttemptStore.submitAttempt(attemptId, {});
    return NextResponse.json(
      {
        attemptId: attempt.attemptId,
        examKey: attempt.examKey,
        setSlug: attempt.setSlug,
        title: attempt.title,
        ...scored,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof MockTestValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}

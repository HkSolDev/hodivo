import { NextResponse } from 'next/server';
import { MockTestValidationError } from '../../../../../src/lib/mock-tests';
import { localMockTestAttemptStore } from '../../../../../src/lib/mock-test-rules';

export async function POST(
  request: Request,
  context: { params: Promise<{ examKey: string; setSlug: string }> },
) {
  const { examKey, setSlug } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 },
    );
  }

  const priorAttemptId =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>).priorAttemptId
      : undefined;

  if (typeof priorAttemptId !== 'string' || priorAttemptId.length === 0) {
    return NextResponse.json(
      { error: 'Expected priorAttemptId.' },
      { status: 400 },
    );
  }

  const prior = localMockTestAttemptStore.getAttempt(priorAttemptId);
  if (!prior || prior.examKey !== examKey || prior.setSlug !== setSlug) {
    return NextResponse.json(
      { error: 'Prior attempt not found.' },
      { status: 404 },
    );
  }

  try {
    const retry =
      localMockTestAttemptStore.startRetryFromAttempt(priorAttemptId);
    return NextResponse.json(
      {
        attemptId: retry.attemptId,
        questionIds: retry.questionIds,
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

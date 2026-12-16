import { NextResponse } from 'next/server';
import { MockTestValidationError } from '../../../../../src/lib/mock-tests';
import { localMockTestAttemptStore } from '../../../../../src/lib/mock-test-rules';

const SLUG_PATTERN = /^[a-z0-9-]{1,120}$/;

function parseSubmitBody(body: unknown): {
  attemptId: string;
  answers: Record<string, string | null>;
} | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  if (
    typeof record.attemptId !== 'string' ||
    record.attemptId.length === 0 ||
    record.attemptId.length > 120
  ) {
    return null;
  }

  const rawAnswers = record.answers;
  if (
    !rawAnswers ||
    typeof rawAnswers !== 'object' ||
    Array.isArray(rawAnswers)
  ) {
    return null;
  }

  const answers: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(
    rawAnswers as Record<string, unknown>,
  )) {
    if (value === null) {
      answers[key] = null;
    } else if (typeof value === 'string' && value.length <= 32) {
      answers[key] = value;
    } else {
      return null;
    }
  }

  return { attemptId: record.attemptId, answers };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ examKey: string; setSlug: string }> },
) {
  const { examKey, setSlug } = await context.params;
  if (!SLUG_PATTERN.test(examKey) || !SLUG_PATTERN.test(setSlug)) {
    return NextResponse.json(
      { error: 'Mock test not found.' },
      { status: 404 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 },
    );
  }

  const parsed = parseSubmitBody(body);
  if (!parsed) {
    return NextResponse.json(
      {
        error:
          'Expected a valid attemptId and an answers object mapping question IDs to options.',
      },
      { status: 400 },
    );
  }

  const attempt = localMockTestAttemptStore.getAttempt(parsed.attemptId);
  if (!attempt || attempt.examKey !== examKey || attempt.setSlug !== setSlug) {
    return NextResponse.json(
      {
        error:
          'Attempt not found or expired for this practice set. Reload or start a fresh attempt.',
      },
      { status: 404 },
    );
  }

  try {
    const scored = localMockTestAttemptStore.submitAttempt(
      parsed.attemptId,
      parsed.answers,
    );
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

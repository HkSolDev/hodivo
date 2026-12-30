import type { ClientMockTestSet } from '../../../src/lib/mock-tests';

export class AttemptRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function postAttempt<T>(
  set: ClientMockTestSet,
  action: 'start' | 'retry' | 'submit',
  body: object | undefined,
  fallback: string,
): Promise<T> {
  const response = await fetch(
    `/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}/${action}`,
    {
      method: 'POST',
      ...(body && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    },
  );
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as {
      error?: string;
    } | null;
    throw new AttemptRequestError(payload?.error ?? fallback, response.status);
  }
  return response.json();
}

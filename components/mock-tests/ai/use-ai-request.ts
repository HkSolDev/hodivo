import { useState } from 'react';

// Shared by the explanation and chat windows.

export type AiTarget = {
  examKey: string;
  setSlug: string;
  attemptId: string;
  questionId: string;
};

export function useAiRequest({
  examKey,
  setSlug,
  attemptId,
  questionId,
}: AiTarget) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Null when it failed; `error` then says why. */
  async function send<T>(action: string, body: object = {}): Promise<T | null> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/mock-tests/${encodeURIComponent(examKey)}/${encodeURIComponent(setSlug)}/${action}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ attemptId, questionId, ...body }),
        },
      );
      const data = await response.json().catch(() => null);
      if (response.ok && data) return data as T;
      setError(data?.error ?? 'Something went wrong. Please try again.');
    } catch {
      setError('Check your connection and try again.');
    } finally {
      setBusy(false);
    }
    return null;
  }

  return { send, busy, error, setError };
}

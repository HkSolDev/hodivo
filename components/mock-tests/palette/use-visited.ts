import { useState } from 'react';
import { readStoredQuestionMs } from '../player/question-time';

// A question counts as visited once shown. The stored per-question time
// brings earlier visits back after a reload.
export function useVisited(
  attemptId: string | null,
  currentId: string | null,
): ReadonlySet<string> {
  const [seen, setSeen] = useState({
    attemptId: null as string | null,
    ids: new Set<string>(),
  });
  if (
    attemptId &&
    currentId &&
    (seen.attemptId !== attemptId || !seen.ids.has(currentId))
  ) {
    const earlier =
      seen.attemptId === attemptId
        ? seen.ids
        : Object.keys(readStoredQuestionMs(attemptId) ?? {});
    setSeen({ attemptId, ids: new Set(earlier).add(currentId) });
  }
  return seen.ids;
}

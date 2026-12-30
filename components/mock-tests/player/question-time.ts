import { useEffect } from 'react';
import { MAX_QUESTION_SECONDS } from '../../../src/lib/mock-practice';

const MAX_QUESTION_MS = MAX_QUESTION_SECONDS * 1000;
const STORAGE_PREFIX = 'hodivo-mock-question-time:';

export function createQuestionTimeTracker(
  now: () => number = () => Date.now(),
) {
  const baseMs = new Map<string, number>();
  let activeId: string | null = null;
  let visible = true;
  let startedAtMs: number | null = null;

  const flush = (at = now()) => {
    if (activeId === null || startedAtMs === null) return;
    const delta = Math.max(0, at - startedAtMs);
    const prev = baseMs.get(activeId) ?? 0;
    baseMs.set(activeId, Math.min(MAX_QUESTION_MS, prev + delta));
    startedAtMs = visible ? at : null;
  };

  const mergeMs = (
    entries: Readonly<Record<string, number>> | null | undefined,
    scale: number,
    at = now(),
  ) => {
    if (!entries) return;
    flush(at);
    for (const [id, value] of Object.entries(entries)) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        continue;
      }
      const next = Math.min(MAX_QUESTION_MS, Math.floor(value * scale));
      if (next > (baseMs.get(id) ?? 0)) baseMs.set(id, next);
    }
  };

  const collect = (
    scale: number,
    cap: number,
    allowedIds?: ReadonlySet<string>,
    at = now(),
  ): Record<string, number> => {
    flush(at);
    const out: Record<string, number> = {};
    for (const [id, ms] of baseMs) {
      if (allowedIds && !allowedIds.has(id)) continue;
      const val = Math.min(cap, Math.floor(ms / scale));
      if (val > 0) out[id] = val;
    }
    return out;
  };

  return {
    setActive(questionId: string | null, isVisible = visible, at = now()) {
      flush(at);
      activeId = questionId;
      visible = isVisible;
      startedAtMs = activeId !== null && visible ? at : null;
    },
    setVisible(isVisible: boolean, at = now()) {
      if (isVisible === visible) return;
      flush(at);
      visible = isVisible;
      startedAtMs = activeId !== null && visible ? at : null;
    },
    flush,
    hydrate(
      seconds: Readonly<Record<string, number>> | null | undefined,
      at = now(),
    ) {
      mergeMs(seconds, 1000, at);
    },
    hydrateMs(
      msByQuestion: Readonly<Record<string, number>> | null | undefined,
      at = now(),
    ) {
      mergeMs(msByQuestion, 1, at);
    },
    reset() {
      baseMs.clear();
      activeId = null;
      startedAtMs = null;
    },
    snapshot(allowedIds?: ReadonlySet<string>, at = now()) {
      return collect(1000, MAX_QUESTION_SECONDS, allowedIds, at);
    },
    snapshotMs(allowedIds?: ReadonlySet<string>, at = now()) {
      return collect(1, MAX_QUESTION_MS, allowedIds, at);
    },
  };
}

export type QuestionTimeTracker = ReturnType<typeof createQuestionTimeTracker>;

// Draft time survives a reload between saves; storage can be blocked or full.
export function readStoredQuestionMs(
  attemptId: string,
): Record<string, number> | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${attemptId}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const out: Record<string, number> = {};
    for (const [id, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (
        id.length > 0 &&
        id.length <= 120 &&
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value > 0
      ) {
        out[id] = Math.min(MAX_QUESTION_MS, Math.floor(value));
      }
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

export function writeStoredQuestionMs(
  attemptId: string,
  msByQuestion: Readonly<Record<string, number>>,
): void {
  if (Object.keys(msByQuestion).length === 0) return;
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(
      `${STORAGE_PREFIX}${attemptId}`,
      JSON.stringify(msByQuestion),
    );
  } catch {
    return;
  }
}

export function clearStoredQuestionMs(attemptId: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(`${STORAGE_PREFIX}${attemptId}`);
  } catch {
    return;
  }
}

export function isTimeUp({
  isTimedMode,
  groupWindows,
  serverDeadlineMs,
  nowMs,
  clockOffsetMs,
}: {
  isTimedMode: boolean;
  groupWindows: readonly { closesAtMs: number }[];
  serverDeadlineMs: number | null;
  nowMs: number;
  clockOffsetMs: number;
}): boolean {
  const deadlineMs = groupWindows.at(-1)?.closesAtMs ?? serverDeadlineMs;
  return (
    isTimedMode && deadlineMs !== null && nowMs + clockOffsetMs >= deadlineMs
  );
}

export type QuestionTimeState = Parameters<typeof isTimeUp>[0] & {
  attemptId: string | null;
  resuming: boolean;
  resumeError: boolean;
  result: unknown;
  submitting: boolean;
  questionTimeRef: { current: QuestionTimeTracker };
};

export function useQuestionTime(
  state: QuestionTimeState,
  currentQuestionId: string | null,
): void {
  const {
    attemptId,
    resuming,
    resumeError,
    result,
    submitting,
    questionTimeRef,
  } = state;
  const activeQuestionId =
    attemptId &&
    !resuming &&
    !resumeError &&
    !result &&
    !submitting &&
    !isTimeUp(state)
      ? currentQuestionId
      : null;

  useEffect(() => {
    const tracker = questionTimeRef.current;
    if (!attemptId || result) {
      tracker.setActive(null);
      if (attemptId && result) clearStoredQuestionMs(attemptId);
      return;
    }
    if (resuming) {
      tracker.setActive(null);
      return;
    }
    const isVisible = () =>
      typeof document === 'undefined' || document.visibilityState === 'visible';
    const persist = () => {
      tracker.flush();
      writeStoredQuestionMs(attemptId, tracker.snapshotMs());
    };
    tracker.setActive(activeQuestionId, isVisible());

    const onVisibilityChange = () => {
      const nextVisible = isVisible();
      tracker.setVisible(nextVisible);
      if (!nextVisible) writeStoredQuestionMs(attemptId, tracker.snapshotMs());
    };
    const onPageHide = () => persist();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', onPageHide);
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
      }
      persist();
    };
  }, [attemptId, activeQuestionId, resuming, result, questionTimeRef]);
}

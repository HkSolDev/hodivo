import { useEffect, useRef } from 'react';
import { retryDelay } from './retry-delay';
import type { AttemptState } from './use-attempt-state';
import type {
  ClientMockTestSet,
  MockTestAnswer,
} from '../../../src/lib/mock-tests';
import {
  normalizeNatInput,
  parseNatAnswer,
} from '../../../src/lib/mock-test-nat';

type Change = {
  failed: boolean;
  left?: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

export function useAnswerSaving(set: ClientMockTestSet, state: AttemptState) {
  const {
    attemptId,
    activeIds,
    setAnswers,
    setMarkedIds,
    setNatDrafts,
    setSaveStatus,
    result,
    pendingSaveRef,
    natDebounceTimersRef,
    pendingNatPersistsRef,
    questionTimeRef,
  } = state;

  const changes = useRef(new Map<string, Change>()).current;
  const pendingMarkRef = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    const timers = natDebounceTimersRef.current;
    const pending = pendingNatPersistsRef.current;
    return () => {
      for (const timer of Object.values(timers)) clearTimeout(timer);
      // A save still queued when the student leaves is sent once, not retried.
      for (const change of changes.values()) {
        clearTimeout(change.timer);
        change.left = true;
      }
      changes.clear();
      pending.clear();
    };
  }, [attemptId, result, changes]);

  const markChanged = (questionId: string, failed = false) => {
    clearTimeout(changes.get(questionId)?.timer);
    const change: Change = { failed };
    changes.set(questionId, change);
    showStatus();
    return change;
  };

  const showStatus = () => {
    setSaveStatus(
      Array.from(changes.values()).some((change) => change.failed)
        ? 'Not saved'
        : changes.size
          ? 'Saving'
          : 'Saved',
    );
  };

  const enqueueChange = (
    key: string,
    action: 'answer' | 'mark',
    body: Record<string, unknown>,
  ) => {
    if (!attemptId) return;
    // A slow review mark must not queue answers past a section deadline.
    const queue = action === 'mark' ? pendingMarkRef : pendingSaveRef;
    const change = markChanged(key);
    const current = () => changes.get(key) === change;
    const enqueue = (failures: number) => {
      const savePromise = (async (): Promise<boolean> => {
        await queue.current;
        if (!current() && !change.left) return false;
        let status: number | undefined;
        try {
          const questionSeconds = questionTimeRef.current.snapshot(
            new Set(activeIds),
          );
          const response = await fetch(
            `/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}/${action}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                attemptId,
                ...body,
                ...(Object.keys(questionSeconds).length > 0
                  ? { questionSeconds }
                  : {}),
              }),
            },
          );
          // Save timestamps predate the write. Keep the clock from start or resume.
          if (!current()) return false;
          if (response.ok) {
            changes.delete(key);
            showStatus();
            return true;
          }
          status = response.status;
        } catch {
          if (!current()) return false;
        }
        change.failed = true;
        showStatus();
        const delay = retryDelay(failures, status);
        if (delay !== null)
          change.timer = setTimeout(() => enqueue(failures + 1), delay);
        return false;
      })();
      queue.current = savePromise;
      void savePromise.finally(() => {
        if (queue.current === savePromise) queue.current = null;
      });
    };
    enqueue(0);
  };

  const persistAnswer = (questionId: string, optionId: MockTestAnswer) => {
    enqueueChange(`answer:${questionId}`, 'answer', { questionId, optionId });
  };

  const toggleMark = (questionId: string, marked: boolean) => {
    setMarkedIds((prev) =>
      marked
        ? prev.includes(questionId)
          ? prev
          : [...prev, questionId]
        : prev.filter((id) => id !== questionId),
    );
    enqueueChange(`mark:${questionId}`, 'mark', { questionId, marked });
  };

  const clearNatTimer = (questionId: string) => {
    const existing = natDebounceTimersRef.current[questionId];
    if (existing !== undefined) {
      clearTimeout(existing);
      delete natDebounceTimersRef.current[questionId];
    }
  };

  const clearAllNatTimers = () => {
    for (const id of Object.keys(natDebounceTimersRef.current))
      clearNatTimer(id);
    pendingNatPersistsRef.current.clear();
  };

  // Typed answers wait briefly before saving. Submit and exit send them now.
  const sendQueuedNat = () => {
    const queued = [...pendingNatPersistsRef.current];
    clearAllNatTimers();
    for (const [questionId, value] of queued) persistAnswer(questionId, value);
    return queued;
  };

  /** True once every change is stored; a stuck request counts as not stored. */
  const flush = async () => {
    sendQueuedNat();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all([pendingSaveRef.current, pendingMarkRef.current]),
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, 5000);
      }),
    ]);
    clearTimeout(timeout);
    return changes.size === 0;
  };

  const scheduleNatPersist = (questionId: string, value: string | null) => {
    clearNatTimer(questionId);
    markChanged(`answer:${questionId}`);
    pendingNatPersistsRef.current.set(questionId, value);
    natDebounceTimersRef.current[questionId] = setTimeout(() => {
      delete natDebounceTimersRef.current[questionId];
      pendingNatPersistsRef.current.delete(questionId);
      persistAnswer(questionId, value);
    }, 350);
  };

  const handleNatChange = (questionId: string, raw: string) => {
    setNatDrafts((prev) => ({ ...prev, [questionId]: raw }));
    const normalized = normalizeNatInput(raw);
    if (normalized === null) {
      setAnswers((prev) => ({ ...prev, [questionId]: null }));
      scheduleNatPersist(questionId, null);
      return;
    }
    if (parseNatAnswer(raw) !== null) {
      setAnswers((prev) => ({ ...prev, [questionId]: normalized }));
      scheduleNatPersist(questionId, normalized);
      return;
    }
    markChanged(`answer:${questionId}`, true);
    // Partial or invalid draft: cancel any queued save and avoid HTTP 400.
    clearNatTimer(questionId);
    pendingNatPersistsRef.current.delete(questionId);
  };

  const selectOption = (questionId: string, optionId: MockTestAnswer) => {
    setAnswers((prev) => ({ ...prev, [questionId]: optionId }));
    persistAnswer(questionId, optionId);
  };

  const clearOption = (questionId: string) => {
    clearNatTimer(questionId);
    pendingNatPersistsRef.current.delete(questionId);
    setNatDrafts((prev) =>
      Object.hasOwn(prev, questionId) ? { ...prev, [questionId]: '' } : prev,
    );
    setAnswers((prev) => ({ ...prev, [questionId]: null }));
    persistAnswer(questionId, null);
  };

  return {
    pendingMarkRef,
    persistAnswer,
    toggleMark,
    clearAllNatTimers,
    sendQueuedNat,
    flush,
    handleNatChange,
    selectOption,
    clearOption,
  };
}

import { useEffect } from 'react';
import type { AttemptState } from './use-attempt-state';
import type {
  ClientMockTestSet,
  MockTestAnswer,
} from '../../../src/lib/mock-tests';
import {
  normalizeNatInput,
  parseNatAnswer,
} from '../../../src/lib/mock-test-nat';

export function useAnswerSaving(set: ClientMockTestSet, state: AttemptState) {
  const {
    attemptId,
    setAnswers,
    setNatDrafts,
    setConfirmingSkip,
    setError,
    setClockOffsetMs,
    pendingSaveRef,
    natDebounceTimersRef,
    pendingNatPersistsRef,
  } = state;

  useEffect(() => {
    const timers = natDebounceTimersRef.current;
    const pending = pendingNatPersistsRef.current;
    return () => {
      for (const timer of Object.values(timers)) {
        clearTimeout(timer);
      }
      pending.clear();
    };
  }, []);

  const persistAnswer = (questionId: string, optionId: MockTestAnswer) => {
    if (!attemptId) return;
    const savePromise = (async (): Promise<boolean> => {
      await pendingSaveRef.current;
      try {
        const response = await fetch(
          `/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}/answer`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ attemptId, questionId, optionId }),
          },
        );
        const data = (await response.json().catch(() => ({}))) as {
          acceptedAnswers?: Record<string, MockTestAnswer>;
          serverNowMs?: number;
          error?: string;
        };
        if (typeof data.serverNowMs === 'number') {
          setClockOffsetMs(data.serverNowMs - Date.now());
        }
        if (!response.ok) {
          if (data.error) setError(data.error);
          return false;
        }
        return true;
      } catch {
        return false;
      }
    })();
    pendingSaveRef.current = savePromise;
    void savePromise.finally(() => {
      if (pendingSaveRef.current === savePromise) {
        pendingSaveRef.current = null;
      }
    });
  };

  const clearNatTimer = (questionId: string) => {
    const existing = natDebounceTimersRef.current[questionId];
    if (existing !== undefined) {
      clearTimeout(existing);
      delete natDebounceTimersRef.current[questionId];
    }
  };

  const clearAllNatTimers = () => {
    for (const timer of Object.values(natDebounceTimersRef.current)) {
      clearTimeout(timer);
    }
    natDebounceTimersRef.current = {};
    pendingNatPersistsRef.current.clear();
  };

  const scheduleNatPersist = (questionId: string, value: string | null) => {
    clearNatTimer(questionId);
    pendingNatPersistsRef.current.set(questionId, value);
    natDebounceTimersRef.current[questionId] = setTimeout(() => {
      delete natDebounceTimersRef.current[questionId];
      pendingNatPersistsRef.current.delete(questionId);
      persistAnswer(questionId, value);
    }, 350);
  };

  const handleNatChange = (questionId: string, raw: string) => {
    setNatDrafts((prev) => ({ ...prev, [questionId]: raw }));
    setConfirmingSkip(false);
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
    // Partial or invalid draft: cancel any queued save and avoid HTTP 400.
    clearNatTimer(questionId);
    pendingNatPersistsRef.current.delete(questionId);
  };

  const selectOption = (questionId: string, optionId: MockTestAnswer) => {
    setAnswers((prev) => ({ ...prev, [questionId]: optionId }));
    setConfirmingSkip(false);
    persistAnswer(questionId, optionId);
  };

  const clearOption = (questionId: string) => {
    clearNatTimer(questionId);
    pendingNatPersistsRef.current.delete(questionId);
    setNatDrafts((prev) =>
      Object.hasOwn(prev, questionId) ? { ...prev, [questionId]: '' } : prev,
    );
    setAnswers((prev) => ({ ...prev, [questionId]: null }));
    setConfirmingSkip(false);
    persistAnswer(questionId, null);
  };

  return {
    persistAnswer,
    clearAllNatTimers,
    handleNatChange,
    selectOption,
    clearOption,
  };
}

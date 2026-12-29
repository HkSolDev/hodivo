import { useEffect, useRef } from 'react';
import { retryDelay } from './retry-delay';
import type { AttemptState } from './use-attempt-state';
import type {
  ClientMockTestSet,
  MockTestAnswer,
} from '../../../src/lib/mock-tests';
import {
  isNatQuestion,
  normalizeNatInput,
  parseNatAnswer,
} from '../../../src/lib/mock-test-nat';
import type { MockTestDisplayResult } from '../results/results-view';
import type { useAttemptTimer } from './use-attempt-timer';
import type { useQuestions } from './use-questions';
import type { useAnswerSaving } from './use-answer-saving';

export function useSubmitAttempt(
  set: ClientMockTestSet,
  state: AttemptState,
  {
    allAttemptQuestions,
    blankCount,
    invalidNatCount,
  }: ReturnType<typeof useQuestions>,
  { persistAnswer, clearAllNatTimers }: ReturnType<typeof useAnswerSaving>,
  { serverNow, finalDeadlineMs }: ReturnType<typeof useAttemptTimer>,
) {
  const {
    attemptId,
    answers,
    natDrafts,
    confirmingSkip,
    setConfirmingSkip,
    setSubmitting,
    setError,
    result,
    setResult,
    pendingSaveRef,
    pendingNatPersistsRef,
    autoSubmittedRef,
    resultHeadingRef,
    isTimedMode,
  } = state;

  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      clearTimeout(retryTimer.current);
    };
  }, [attemptId, result]);

  const submitAttempt = async (failures = 0) => {
    clearTimeout(retryTimer.current);
    let status: number | undefined;
    setSubmitting(true);
    setError(null);
    try {
      const sanitizedAnswers: Record<string, MockTestAnswer> = { ...answers };
      const pendingNatEntries = Array.from(
        pendingNatPersistsRef.current.entries(),
      );
      clearAllNatTimers();
      for (const [qId, val] of pendingNatEntries) {
        sanitizedAnswers[qId] = val;
        persistAnswer(qId, val);
      }
      for (const question of allAttemptQuestions) {
        if (!isNatQuestion(question)) continue;
        const draft = natDrafts[question.id];
        if (draft === undefined) continue;
        const trimmed = normalizeNatInput(draft);
        if (trimmed === null || parseNatAnswer(draft) === null) {
          sanitizedAnswers[question.id] = null;
        } else {
          sanitizedAnswers[question.id] = trimmed;
        }
      }
      if (pendingSaveRef.current) {
        await pendingSaveRef.current;
      }
      const response = await fetch(
        `/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            attemptId,
            answers: sanitizedAnswers,
          }),
        },
      );
      if (!response.ok) {
        status = response.status;
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(body.error ?? 'Could not grade this practice set.');
      }
      const graded = (await response.json()) as MockTestDisplayResult;
      setResult(graded);
      setConfirmingSkip(false);
      requestAnimationFrame(() => {
        resultHeadingRef.current?.scrollIntoView({
          block: 'start',
          behavior: 'smooth',
        });
        resultHeadingRef.current?.focus();
      });
    } catch (err) {
      const delay = retryDelay(failures, status);
      if (active.current && autoSubmittedRef.current && delay !== null) {
        retryTimer.current = setTimeout(
          () => void submitAttempt(failures + 1),
          delay,
        );
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Could not grade this practice set.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if ((blankCount > 0 || invalidNatCount > 0) && !confirmingSkip) {
      setConfirmingSkip(true);
      return;
    }
    await submitAttempt();
  };

  useEffect(() => {
    if (
      !isTimedMode ||
      !attemptId ||
      result ||
      finalDeadlineMs === null ||
      state.submitting ||
      autoSubmittedRef.current
    ) {
      return;
    }
    if (serverNow >= finalDeadlineMs) {
      autoSubmittedRef.current = true;
      void submitAttempt();
    }
  });
  return handleSubmit;
}

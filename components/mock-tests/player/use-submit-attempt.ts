import { postAttempt, AttemptRequestError } from './attempt-request';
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
import { clearStoredQuestionMs } from './question-time';

export function useSubmitAttempt(
  set: ClientMockTestSet,
  state: AttemptState,
  { allAttemptQuestions }: ReturnType<typeof useQuestions>,
  {
    persistAnswer,
    clearAllNatTimers,
    pendingMarkRef,
  }: ReturnType<typeof useAnswerSaving>,
  { serverNow, finalDeadlineMs }: ReturnType<typeof useAttemptTimer>,
) {
  const {
    attemptId,
    activeIds,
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
    questionTimeRef,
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
    // Also closes the dialog when the timer submits, so progress and errors show.
    setConfirmingSkip(false);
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
      const pending = Promise.all([
        pendingSaveRef.current,
        pendingMarkRef.current,
      ]);
      if (finalDeadlineMs === null) await pending;
      else {
        // Reserve four seconds of the server's five-second grace for submission.
        const waitMs = Math.max(
          0,
          finalDeadlineMs + 1000 - Date.now() - state.clockOffsetMs,
        );
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const limit = new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, waitMs);
        });
        await Promise.race([pending, limit]);
        clearTimeout(timeout);
      }
      const questionSeconds = questionTimeRef.current.snapshot(
        new Set(activeIds),
      );
      const graded = await postAttempt<MockTestDisplayResult>(
        set,
        'submit',
        {
          attemptId,
          answers: sanitizedAnswers,
          ...(Object.keys(questionSeconds).length > 0
            ? { questionSeconds }
            : {}),
        },
        'Could not grade this practice set.',
      );
      questionTimeRef.current.setActive(null);
      if (attemptId) clearStoredQuestionMs(attemptId);
      setResult(graded);
      requestAnimationFrame(() => {
        resultHeadingRef.current?.scrollIntoView({
          block: 'start',
          behavior: 'smooth',
        });
        resultHeadingRef.current?.focus();
      });
    } catch (err) {
      const delay = retryDelay(
        failures,
        err instanceof AttemptRequestError ? err.status : undefined,
      );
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
    // Always ask: a timed section change can alter the counts while open.
    if (!confirmingSkip) {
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

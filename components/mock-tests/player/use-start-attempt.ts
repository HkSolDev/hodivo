import type { AttemptState } from './use-attempt-state';
import type {
  ClientMockTestSet,
  ClientMockQuestion,
} from '../../../src/lib/mock-tests';
import type { TimedGroupWindow } from '../../../src/lib/mock-test-rules';

export function useStartAttempt(
  set: ClientMockTestSet,
  state: AttemptState,
  clearAllNatTimers: () => void,
) {
  const {
    attemptId,
    setAttemptId,
    setActiveIds,
    setAttemptQuestions,
    setCurrentIndex,
    setAnswers,
    setNatDrafts,
    setConfirmingSkip,
    setError,
    setSaveStatus,
    setStarting,
    startingRef,
    setRetryError,
    result,
    setResult,
    setGroupWindows,
    setServerDeadlineMs,
    setClockOffsetMs,
    setNowMs,
    autoSubmittedRef,
    setIsRetryAttempt,
  } = state;

  const startFreshAttempt = (
    questionIds: string[],
    nextAttemptId: string,
    options?: {
      isRetry?: boolean;
      nextGroupWindows?: TimedGroupWindow[];
      nextDeadlineAtMs?: number | null;
      serverNowMs?: number;
    },
  ) => {
    autoSubmittedRef.current = false;
    clearAllNatTimers();
    setAttemptId(nextAttemptId);
    setActiveIds(questionIds);
    setCurrentIndex(0);
    setAnswers({});
    setNatDrafts({});
    setConfirmingSkip(false);
    setResult(null);
    setError(null);
    setSaveStatus(null);
    setRetryError(null);
    setIsRetryAttempt(Boolean(options?.isRetry));
    setGroupWindows(options?.nextGroupWindows ?? []);
    setServerDeadlineMs(options?.nextDeadlineAtMs ?? null);
    if (typeof options?.serverNowMs === 'number') {
      setClockOffsetMs(options.serverNowMs - Date.now());
      setNowMs(Date.now());
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('attemptId', nextAttemptId);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const handleRetryMissed = async () => {
    const priorId = result?.attemptId ?? attemptId;
    if (!priorId) {
      setRetryError('Cannot start retry: missing server attempt ID.');
      return;
    }
    setRetryError(null);
    try {
      const response = await fetch(
        `/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}/retry`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ priorAttemptId: priorId }),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(body.error ?? 'Could not start retry attempt.');
      }
      const data = (await response.json()) as {
        attemptId: string;
        questionIds: string[];
      };
      startFreshAttempt(data.questionIds, data.attemptId, { isRetry: true });
    } catch (err) {
      setRetryError(
        err instanceof Error ? err.message : 'Could not start retry attempt.',
      );
    }
  };

  const handlePracticeAgain = async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setRetryError(null);
    try {
      const response = await fetch(
        `/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}/start`,
        { method: 'POST' },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(body.error ?? 'Could not start a new practice set.');
      }
      const data = (await response.json()) as {
        attemptId: string;
        questionIds: string[];
        questions: ClientMockQuestion[];
        groupWindows?: TimedGroupWindow[];
        deadlineAtMs?: number | null;
        serverNowMs?: number;
      };
      setAttemptQuestions(data.questions);
      startFreshAttempt(data.questionIds, data.attemptId, {
        isRetry: false,
        nextGroupWindows: data.groupWindows ?? [],
        nextDeadlineAtMs: data.deadlineAtMs ?? null,
        serverNowMs: data.serverNowMs,
      });
    } catch (err) {
      setRetryError(
        err instanceof Error
          ? err.message
          : 'Could not start a new practice set.',
      );
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  };

  return { handleRetryMissed, handlePracticeAgain };
}

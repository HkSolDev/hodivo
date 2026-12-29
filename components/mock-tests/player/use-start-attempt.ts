import type { AttemptState } from './use-attempt-state';
import type {
  ClientMockTestSet,
  ClientMockQuestion,
} from '../../../src/lib/mock-tests';
import {
  fitPracticeSetup,
  type PracticeSetup,
} from '../../../src/lib/mock-practice';
import type { SectionChoice } from '../setup/setup-choices';
import type { TimedGroupWindow } from '../../../src/lib/mock-test-rules';

export function useStartAttempt(
  set: ClientMockTestSet,
  state: AttemptState,
  clearAllNatTimers: () => void,
  sections: readonly SectionChoice[] = [],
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
    setAttemptTitle,
    setPracticeSetup,
  } = state;

  const startFreshAttempt = (
    questionIds: string[],
    nextAttemptId: string,
    options?: {
      isRetry?: boolean;
      nextGroupWindows?: TimedGroupWindow[];
      nextDeadlineAtMs?: number | null;
      serverNowMs?: number;
      title?: string;
    },
  ) => {
    autoSubmittedRef.current = false;
    clearAllNatTimers();
    setAttemptId(nextAttemptId);
    if (options?.title) setAttemptTitle(options.title);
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
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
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
        title?: string;
      };
      startFreshAttempt(data.questionIds, data.attemptId, {
        isRetry: true,
        title: data.title,
      });
    } catch (err) {
      setRetryError(
        err instanceof Error ? err.message : 'Could not start retry attempt.',
      );
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  };

  // No setup means a full paper: the server takes the start without a body.
  const handlePracticeAgain = async (setup?: PracticeSetup) => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setRetryError(null);
    try {
      const response = await fetch(
        `/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}/start`,
        {
          method: 'POST',
          ...(setup && {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(setup),
          }),
        },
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
        title?: string;
      };
      if (setup) setPracticeSetup(setup);
      setAttemptQuestions(data.questions);
      startFreshAttempt(data.questionIds, data.attemptId, {
        isRetry: false,
        nextGroupWindows: data.groupWindows ?? [],
        nextDeadlineAtMs: data.deadlineAtMs ?? null,
        serverNowMs: data.serverNowMs,
        title: data.title,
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

  // Results restart with the same choices; full papers have none.
  const handleRestart = () =>
    handlePracticeAgain(
      set.kind !== 'source-paper' && state.practiceSetup
        ? fitPracticeSetup(
            state.practiceSetup,
            sections,
            set.paceSeconds ?? null,
          )
        : undefined,
    );

  return { handleRetryMissed, handlePracticeAgain, handleRestart };
}

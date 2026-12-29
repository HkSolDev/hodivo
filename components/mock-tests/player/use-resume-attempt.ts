import { useEffect } from 'react';
import type { AttemptState } from './use-attempt-state';
import type {
  ClientMockTestSet,
  ClientMockQuestion,
  MockTestAnswer,
} from '../../../src/lib/mock-tests';
import type { TimedGroupWindow } from '../../../src/lib/mock-test-rules';
import type { MockTestDisplayResult } from '../results/results-view';
import { isNatQuestion } from '../../../src/lib/mock-test-nat';
import { practiceSetupOf } from '../../../src/lib/mock-practice';
import { parseStoredChoice, readStoredChoice } from '../setup/setup-choices';

export function useResumeAttempt(
  set: ClientMockTestSet,
  state: AttemptState,
  initialAttemptId?: string | null,
) {
  const {
    setAttemptId,
    setActiveIds,
    setAttemptQuestions,
    setResuming,
    setResumeError,
    setAnswers,
    setMarkedIds,
    setNatDrafts,
    setResult,
    setGroupWindows,
    setServerDeadlineMs,
    setClockOffsetMs,
    setNowMs,
    setIsRetryAttempt,
    setAttemptTitle,
    setPracticeSetup,
  } = state;

  useEffect(() => {
    if (!initialAttemptId) return;
    let cancelled = false;
    const controller = new AbortController();
    fetch(
      `/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}/attempt?attemptId=${encodeURIComponent(initialAttemptId)}`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) throw new Error('Attempt unavailable');
        return (await response.json()) as {
          attemptId?: string;
          isRetry?: boolean;
          questionIds?: string[];
          questions?: ClientMockQuestion[];
          selections?: Record<string, MockTestAnswer>;
          markedQuestionIds?: string[];
          result?: MockTestDisplayResult | null;
          groupWindows?: TimedGroupWindow[];
          deadlineAtMs?: number | null;
          serverNowMs?: number;
          title?: string;
          durationSeconds?: number | null;
        };
      })
      .then((data) => {
        if (cancelled || !data) return;
        if (typeof data.attemptId === 'string') {
          setAttemptId(data.attemptId);
        }
        if (Array.isArray(data.questionIds) && data.questionIds.length > 0) {
          setActiveIds(data.questionIds);
          setIsRetryAttempt(data.isRetry === true);
        }
        if (data.questions) setAttemptQuestions(data.questions);
        if (data.title) setAttemptTitle(data.title);
        if (set.kind !== 'source-paper' && data.questions) {
          const saved = practiceSetupOf(
            data.questions,
            data.durationSeconds ?? null,
            set.paceSeconds ?? null,
          );
          // A retry holds only the missed questions, so prefer the last choice.
          setPracticeSetup(
            data.isRetry
              ? { ...saved, ...parseStoredChoice(readStoredChoice()) }
              : saved,
          );
        }
        if (data.selections) {
          setAnswers(data.selections);
          const resumeQuestions = data.questions ?? set.questions;
          const resumeById = new Map(resumeQuestions.map((q) => [q.id, q]));
          const nextNatDrafts: Record<string, string> = {};
          for (const [qId, val] of Object.entries(data.selections)) {
            const q = resumeById.get(qId);
            if (typeof val === 'string' && q && isNatQuestion(q)) {
              nextNatDrafts[qId] = val;
            }
          }
          setNatDrafts(nextNatDrafts);
        }
        setMarkedIds(
          Array.isArray(data.markedQuestionIds)
            ? data.markedQuestionIds.filter(
                (id): id is string => typeof id === 'string',
              )
            : [],
        );
        if (Array.isArray(data.groupWindows)) {
          setGroupWindows(data.groupWindows);
        }
        if (typeof data.deadlineAtMs === 'number') {
          setServerDeadlineMs(data.deadlineAtMs);
        } else if (data.deadlineAtMs === null) {
          setServerDeadlineMs(null);
        }
        if (typeof data.serverNowMs === 'number') {
          setClockOffsetMs(data.serverNowMs - Date.now());
          setNowMs(Date.now());
        }
        if (data.result) {
          setResult(data.result);
        }
      })
      .catch(() => {
        if (!cancelled) setResumeError(true);
      })
      .finally(() => {
        if (!cancelled) setResuming(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [initialAttemptId, set.examKey, set.setSlug]);
}

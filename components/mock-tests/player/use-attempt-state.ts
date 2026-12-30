import { useState, useRef } from 'react';
import type {
  ClientMockQuestion,
  ClientMockTestSet,
  MockTestAnswer,
} from '../../../src/lib/mock-tests';
import type { PracticeSetup } from '../../../src/lib/mock-practice';
import type { TimedGroupWindow } from '../../../src/lib/mock-test-rules';
import type { MockTestDisplayResult } from '../results/results-view';
import { createQuestionTimeTracker } from './question-time';

export function useAttemptState(
  set: ClientMockTestSet,
  initialAttemptId?: string | null,
) {
  const [attemptId, setAttemptId] = useState<string | null>(
    initialAttemptId ?? null,
  );
  const [activeIds, setActiveIds] = useState<string[]>(() =>
    set.questions.map((q) => q.id),
  );
  const [attemptQuestions, setAttemptQuestions] = useState<
    readonly ClientMockQuestion[] | null
  >(null);
  const [resuming, setResuming] = useState(Boolean(initialAttemptId));
  const [resumeError, setResumeError] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, MockTestAnswer>>({});
  const [markedIds, setMarkedIds] = useState<string[]>([]);
  const [natDrafts, setNatDrafts] = useState<Record<string, string>>({});
  const [confirmingSkip, setConfirmingSkip] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveStatus, setSaveStatus] = useState<
    'Saving' | 'Saved' | 'Not saved' | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [result, setResult] = useState<MockTestDisplayResult | null>(null);
  const [missedFirst, setMissedFirst] = useState(true);
  const [groupWindows, setGroupWindows] = useState<readonly TimedGroupWindow[]>(
    [],
  );
  const [serverDeadlineMs, setServerDeadlineMs] = useState<number | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pendingSaveRef = useRef<Promise<boolean> | null>(null);
  const natDebounceTimersRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const pendingNatPersistsRef = useRef<Map<string, string | null>>(new Map());
  const questionTimeRef = useRef(createQuestionTimeTracker());
  const autoSubmittedRef = useRef(false);
  const questionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const [isRetryAttempt, setIsRetryAttempt] = useState(false);

  const [attemptTitle, setAttemptTitle] = useState<string | null>(null);
  const [practiceSetup, setPracticeSetup] = useState<PracticeSetup | null>(
    null,
  );

  const isTimedMode =
    !isRetryAttempt && (serverDeadlineMs !== null || Boolean(set.isTimed));
  return {
    attemptId,
    setAttemptId,
    activeIds,
    setActiveIds,
    attemptQuestions,
    setAttemptQuestions,
    resuming,
    setResuming,
    resumeError,
    setResumeError,
    currentIndex,
    setCurrentIndex,
    answers,
    setAnswers,
    markedIds,
    setMarkedIds,
    natDrafts,
    setNatDrafts,
    confirmingSkip,
    setConfirmingSkip,
    submitting,
    setSubmitting,
    saveStatus,
    setSaveStatus,
    error,
    setError,
    starting,
    setStarting,
    startingRef,
    retryError,
    setRetryError,
    result,
    setResult,
    missedFirst,
    setMissedFirst,
    groupWindows,
    setGroupWindows,
    serverDeadlineMs,
    setServerDeadlineMs,
    clockOffsetMs,
    setClockOffsetMs,
    nowMs,
    setNowMs,
    pendingSaveRef,
    natDebounceTimersRef,
    pendingNatPersistsRef,
    questionTimeRef,
    autoSubmittedRef,
    questionHeadingRef,
    resultHeadingRef,
    isRetryAttempt,
    setIsRetryAttempt,
    isTimedMode,
    attemptTitle,
    setAttemptTitle,
    practiceSetup,
    setPracticeSetup,
  };
}

export type AttemptState = ReturnType<typeof useAttemptState>;

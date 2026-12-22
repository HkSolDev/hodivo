'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  isNatQuestion,
  NAT_MAX_LENGTH,
  normalizeNatInput,
  parseNatAnswer,
} from '../../src/lib/mock-test-nat';
import type {
  ClientMockQuestion,
  ClientMockTestSet,
  MockTestGradeResult,
  MockTestAnswer,
} from '../../src/lib/mock-tests';
import type {
  SectionScoreSummary,
  TimedGroupWindow,
} from '../../src/lib/mock-test-rules';
import { resolveDiagramImageSrc } from '../../src/lib/mock-test-diagrams';
import { QuestionDiagram } from './question-diagram';
import styles from './mock-tests.module.css';

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export interface ScoredDisplayFields {
  readonly attemptId?: string | null;
  readonly ruleLabel?: string | null;
  readonly markingScale?: number | null;
  readonly overallMarksScaled?: number | null;
  readonly maxMarksScaled?: number | null;
  readonly markingBreakdown?: string | null;
  readonly sectionScores?: readonly SectionScoreSummary[];
}

export type MockTestDisplayResult = MockTestGradeResult & ScoredDisplayFields;

function formatMarks(scaled: number, scale: number): string {
  if (scale === 3 && scaled % 3 !== 0) {
    const absolute = Math.abs(scaled);
    const whole = Math.floor(absolute / 3);
    return `${scaled < 0 ? '−' : ''}${whole || ''}${absolute % 3 === 1 ? '⅓' : '⅔'}`;
  }
  const value = scaled / scale;
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace(/\.?0+$/, '');
}

function optionLabel(
  question: ClientMockQuestion,
  optionId: string | null,
): string {
  if (!optionId) return 'Skipped';
  const found = question.options.find((opt) => opt.id === optionId);
  if (!found) return optionId;
  if (!found.text.trim() && resolveDiagramImageSrc(found)) {
    const alt = found.diagramAlt?.trim();
    return `${found.id.toUpperCase()}. ${alt ? `[Diagram: ${alt}]` : '[Diagram option]'}`;
  }
  return `${found.id.toUpperCase()}. ${found.text}`;
}

function ReviewOptionValue({
  question,
  optionId,
}: {
  question: ClientMockQuestion;
  optionId: string | null;
}) {
  const found = optionId
    ? question.options.find((opt) => opt.id === optionId)
    : undefined;
  const diagramSrc = found ? resolveDiagramImageSrc(found) : null;
  const label = optionLabel(question, optionId);
  if (!found || !diagramSrc) {
    return <span>{label}</span>;
  }
  return (
    <span className={styles.optionContent}>
      <span>{label}</span>
      <QuestionDiagram
        diagramUrl={found.diagramUrl}
        diagramSvg={found.diagramSvg}
        diagramAlt={found.diagramAlt}
        fallbackAlt={`Option ${found.id.toUpperCase()} diagram`}
        variant="review-option"
      />
    </span>
  );
}

function isNatPartialToken(trimmed: string): boolean {
  return (
    trimmed === '-' ||
    trimmed === '+' ||
    trimmed === '.' ||
    trimmed === '-.' ||
    trimmed === '+.'
  );
}

function getNatValidationHint(
  raw: string,
): { tone: 'neutral' | 'error'; message: string } | null {
  const trimmed = normalizeNatInput(raw);
  if (trimmed === null) return null;
  if (parseNatAnswer(raw) !== null) return null;
  if (isNatPartialToken(trimmed)) {
    return { tone: 'neutral', message: 'Finish entering a valid number.' };
  }
  return {
    tone: 'error',
    message: 'Use digits, optional sign, and decimal point only.',
  };
}

function NatAnswerInput({
  questionId,
  questionNumber,
  value,
  onChange,
}: {
  questionId: string;
  questionNumber: number;
  value: string;
  onChange: (nextValue: string) => void;
}) {
  const inputId = `nat-answer-${questionId}`;
  const hintId = `nat-hint-${questionId}`;
  const statusId = `nat-status-${questionId}`;
  const hint = getNatValidationHint(value);

  return (
    <div className={styles.natField}>
      <label htmlFor={inputId} className={styles.natLabel}>
        Numerical answer
      </label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        maxLength={NAT_MAX_LENGTH}
        className={styles.natInput}
        value={value}
        placeholder="e.g. 14 or -3.25"
        aria-label={`Question ${questionNumber} numerical answer`}
        aria-describedby={hint ? `${hintId} ${statusId}` : hintId}
        aria-invalid={hint?.tone === 'error' ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={hintId} className={styles.natHint}>
        Enter a decimal number (no units or commas).
      </p>
      {hint ? (
        <p
          id={statusId}
          role={hint.tone === 'error' ? 'alert' : 'status'}
          className={
            hint.tone === 'error'
              ? styles.natFeedbackError
              : styles.natFeedbackNeutral
          }
        >
          {hint.message}
        </p>
      ) : null}
    </div>
  );
}

export function MockTestPractice({
  set,
  initialAttemptId,
}: {
  set: ClientMockTestSet;
  initialAttemptId?: string | null;
}) {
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
  const [natDrafts, setNatDrafts] = useState<Record<string, string>>({});
  const [confirmingSkip, setConfirmingSkip] = useState(false);
  const [submitting, setSubmitting] = useState(false);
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
  const autoSubmittedRef = useRef(false);
  const questionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const [isRetryAttempt, setIsRetryAttempt] = useState(false);

  const isTimedMode = Boolean(set.isTimed) && !isRetryAttempt;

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
          questionIds?: string[];
          questions?: ClientMockQuestion[];
          selections?: Record<string, MockTestAnswer>;
          result?: MockTestDisplayResult | null;
          groupWindows?: TimedGroupWindow[];
          deadlineAtMs?: number | null;
          serverNowMs?: number;
        };
      })
      .then((data) => {
        if (cancelled || !data) return;
        if (typeof data.attemptId === 'string') {
          setAttemptId(data.attemptId);
        }
        if (Array.isArray(data.questionIds) && data.questionIds.length > 0) {
          setActiveIds(data.questionIds);
          setIsRetryAttempt(data.deadlineAtMs === null);
        }
        if (data.questions) setAttemptQuestions(data.questions);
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

  useEffect(() => {
    if (
      !isTimedMode ||
      !attemptId ||
      result ||
      (groupWindows.length === 0 && serverDeadlineMs === null)
    ) {
      return;
    }
    const timer = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(timer);
  }, [isTimedMode, attemptId, result, groupWindows.length, serverDeadlineMs]);

  const serverNow = nowMs + clockOffsetMs;
  const activeGroup =
    isTimedMode && groupWindows.length > 0
      ? (groupWindows.find(
          (g) => serverNow >= g.opensAtMs && serverNow < g.closesAtMs,
        ) ?? null)
      : null;
  const finalDeadlineMs = isTimedMode
    ? groupWindows.length > 0
      ? groupWindows[groupWindows.length - 1]!.closesAtMs
      : serverDeadlineMs
    : null;

  useEffect(() => {
    setCurrentIndex(0);
    setConfirmingSkip(false);
  }, [activeGroup?.groupId]);

  const allAttemptQuestions = activeIds
    .map((id) => (attemptQuestions ?? set.questions).find((q) => q.id === id))
    .filter((q): q is ClientMockQuestion => Boolean(q));
  const activeQuestions =
    isTimedMode && activeGroup
      ? allAttemptQuestions.filter((q) =>
          activeGroup.sectionIds.includes(q.sectionId),
        )
      : allAttemptQuestions;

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

  const isQuestionAnswered = (question: ClientMockQuestion): boolean => {
    if (isNatQuestion(question)) {
      const draft = natDrafts[question.id];
      if (draft !== undefined) {
        return parseNatAnswer(draft) !== null;
      }
      const saved = answers[question.id];
      return typeof saved === 'string' && parseNatAnswer(saved) !== null;
    }
    return Boolean(answers[question.id]?.length);
  };

  const isNatDraftInvalid = (question: ClientMockQuestion): boolean => {
    if (!isNatQuestion(question)) return false;
    const draft = natDrafts[question.id];
    if (draft === undefined) return false;
    const trimmed = normalizeNatInput(draft);
    return trimmed !== null && parseNatAnswer(draft) === null;
  };

  const safeIndex = Math.min(
    currentIndex,
    Math.max(0, activeQuestions.length - 1),
  );
  const currentQuestion = activeQuestions[safeIndex] ?? activeQuestions[0];
  const answeredCount = activeQuestions.filter(isQuestionAnswered).length;
  const invalidNatCount = activeQuestions.filter(isNatDraftInvalid).length;
  const blankCount = activeQuestions.length - answeredCount;

  const jumpToQuestion = (nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= activeQuestions.length) return;
    setCurrentIndex(nextIndex);
    setConfirmingSkip(false);
    requestAnimationFrame(() => {
      questionHeadingRef.current?.focus();
    });
  };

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

  const submitAttempt = async () => {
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
      autoSubmittedRef.current
    ) {
      return;
    }
    if (serverNow >= finalDeadlineMs) {
      autoSubmittedRef.current = true;
      void submitAttempt();
    }
  });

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
        groupWindows?: TimedGroupWindow[];
        deadlineAtMs?: number | null;
        serverNowMs?: number;
      };
      setAttemptQuestions(null);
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

  if (resuming) return <p role="status">Loading your attempt…</p>;
  if (resumeError) {
    return (
      <p role="alert">
        This attempt is unavailable. If you just saved it, refresh in a moment.
      </p>
    );
  }

  if (result) {
    return (
      <MockTestResultsView
        set={attemptQuestions ? { ...set, questions: attemptQuestions } : set}
        result={result}
        resultHeadingRef={resultHeadingRef}
        missedFirst={missedFirst}
        retryError={retryError}
        onChangeMissedFirst={setMissedFirst}
        onRetryMissed={() => void handleRetryMissed()}
        onPracticeAgain={() => void handlePracticeAgain()}
      />
    );
  }

  if (!attemptId) {
    return (
      <section>
        <h1>{set.title}</h1>
        <p>
          {set.questionCount}{' '}
          {set.questionCount === 1 ? 'question' : 'questions'}
          {isTimedMode ? ' · Timed paper' : ' · Untimed practice'}
        </p>
        <button
          type="button"
          className="button button-primary"
          disabled={starting}
          onClick={() => void handlePracticeAgain()}
        >
          {starting
            ? 'Starting…'
            : isTimedMode
              ? 'Start timed paper'
              : 'Start practice'}
        </button>
        {retryError && <p role="alert">{retryError}</p>}
      </section>
    );
  }

  if (!currentQuestion) return null;

  const selected = answers[currentQuestion.id] ?? null;

  const activeGroupMeta =
    isTimedMode && activeGroup
      ? set.timedGroups?.find((g) => g.groupId === activeGroup.groupId)
      : undefined;

  const activeDeadlineMs = activeGroup?.closesAtMs ?? finalDeadlineMs;
  const fallbackDurationMs =
    isTimedMode && activeDeadlineMs === null && set.overallDurationSeconds
      ? (set.timedGroups?.[0]?.durationSeconds ?? set.overallDurationSeconds) *
        1000
      : null;
  const remainingMs =
    activeDeadlineMs !== null
      ? activeDeadlineMs - serverNow
      : fallbackDurationMs;
  const markingLabel = set.markingLabel ?? '+3/−1';

  return (
    <form onSubmit={handleSubmit} aria-label={set.title}>
      <div className={styles.previewBanner}>
        <span>
          <strong>{set.title}</strong>
          {isRetryAttempt ? ' · Retry missed & skipped' : ''}
          {isTimedMode
            ? ` · ${activeGroupMeta?.label ?? `Timed (${markingLabel})`}`
            : ' · Untimed practice'}
        </span>
        {isTimedMode && remainingMs !== null ? (
          <span role="timer">
            Remaining: {formatCountdown(remainingMs)} · {answeredCount} of{' '}
            {activeQuestions.length} answered
          </span>
        ) : (
          <span>
            {answeredCount} of {activeQuestions.length} answered
          </span>
        )}
      </div>

      {isTimedMode && groupWindows.length > 0 ? (
        <div
          className={styles.navigator}
          role="status"
          aria-label="Timed section schedule"
        >
          {groupWindows.map((win) => {
            const groupMeta = set.timedGroups?.find(
              (g) => g.groupId === win.groupId,
            );
            const isCurrent = activeGroup?.groupId === win.groupId;
            const isClosed = serverNow >= win.closesAtMs;
            const statusText = isCurrent
              ? 'Active'
              : isClosed
                ? 'Locked'
                : 'Upcoming';
            return (
              <span key={win.groupId} className="badge">
                {groupMeta?.label ?? `Group ${win.order}`}: {statusText}
              </span>
            );
          })}
        </div>
      ) : null}

      <nav className={styles.navigator} aria-label="Question navigator">
        {activeQuestions.map((question, idx) => {
          const isCurrent = idx === currentIndex;
          const isAnswered = isQuestionAnswered(question);
          return (
            <button
              key={question.id}
              type="button"
              className={styles.navPill}
              aria-current={isCurrent ? 'step' : undefined}
              data-answered={isAnswered ? 'true' : undefined}
              aria-label={`Question ${idx + 1}${isAnswered ? ', answered' : ', unanswered'}`}
              onClick={() => jumpToQuestion(idx)}
            >
              {idx + 1}
            </button>
          );
        })}
      </nav>

      {error ? (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      ) : null}

      <article className={styles.questionCard}>
        <div className={styles.questionTop}>
          <div className={styles.questionMeta}>
            <h1
              ref={questionHeadingRef}
              tabIndex={-1}
              className={styles.attemptHeading}
            >
              Question {currentIndex + 1} of {activeQuestions.length}
            </h1>
            <span>· {currentQuestion.sectionLabel}</span>
            <span>· {currentQuestion.topicLabel}</span>
          </div>
          {(
            isNatQuestion(currentQuestion)
              ? (natDrafts[currentQuestion.id]?.length ?? 0) > 0 ||
                Boolean(selected?.length)
              : Boolean(selected?.length)
          ) ? (
            <button
              type="button"
              className={styles.clearButton}
              onClick={() => clearOption(currentQuestion.id)}
            >
              Clear
            </button>
          ) : null}
        </div>

        <p className={styles.prompt}>{currentQuestion.prompt}</p>
        <QuestionDiagram
          diagramUrl={currentQuestion.diagramUrl}
          diagramSvg={currentQuestion.diagramSvg}
          diagramAlt={currentQuestion.diagramAlt}
          fallbackAlt={`Diagram for question ${currentIndex + 1}`}
        />

        {isNatQuestion(currentQuestion) ? (
          <NatAnswerInput
            questionId={currentQuestion.id}
            questionNumber={currentIndex + 1}
            value={
              natDrafts[currentQuestion.id] ??
              (typeof selected === 'string' ? selected : '')
            }
            onChange={(nextValue) =>
              handleNatChange(currentQuestion.id, nextValue)
            }
          />
        ) : (
          <fieldset
            className={styles.optionsList}
            aria-label={`Question ${currentIndex + 1} options`}
          >
            <legend>
              {currentQuestion.allowsMultiple
                ? 'Select all that apply'
                : 'Select one answer'}
            </legend>
            {currentQuestion.options.map((option) => {
              const selectedIds = Array.isArray(selected) ? selected : [];
              const isSelected = currentQuestion.allowsMultiple
                ? selectedIds.includes(option.id)
                : selected === option.id;
              const optionDiagramSrc = resolveDiagramImageSrc(option);
              const hasText = option.text.trim().length > 0;
              const optionAriaLabel = !hasText
                ? `Option ${option.id.toUpperCase()}: ${option.diagramAlt?.trim() || 'Diagram option'}`
                : undefined;
              return (
                <button
                  key={option.id}
                  type="button"
                  className={styles.optionButton}
                  role={currentQuestion.allowsMultiple ? 'checkbox' : undefined}
                  aria-label={optionAriaLabel}
                  aria-checked={
                    currentQuestion.allowsMultiple ? isSelected : undefined
                  }
                  aria-pressed={
                    currentQuestion.allowsMultiple ? undefined : isSelected
                  }
                  onClick={() =>
                    selectOption(
                      currentQuestion.id,
                      currentQuestion.allowsMultiple
                        ? isSelected
                          ? selectedIds.filter((id) => id !== option.id)
                          : [...selectedIds, option.id]
                        : option.id,
                    )
                  }
                >
                  <span className={styles.optionKey} aria-hidden="true">
                    {option.id.toUpperCase()}
                  </span>
                  <span className={styles.optionContent}>
                    {hasText ? <span>{option.text}</span> : null}
                    {optionDiagramSrc ? (
                      <QuestionDiagram
                        diagramUrl={option.diagramUrl}
                        diagramSvg={option.diagramSvg}
                        diagramAlt={option.diagramAlt}
                        fallbackAlt={`Option ${option.id.toUpperCase()} diagram`}
                        variant="option"
                      />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </fieldset>
        )}

        <div className={styles.pagerRow}>
          <button
            type="button"
            className="button button-secondary"
            disabled={currentIndex === 0}
            onClick={() => jumpToQuestion(currentIndex - 1)}
          >
            ← Previous
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={currentIndex === activeQuestions.length - 1}
            onClick={() => jumpToQuestion(currentIndex + 1)}
          >
            Next →
          </button>
        </div>
      </article>

      {confirmingSkip && (blankCount > 0 || invalidNatCount > 0) ? (
        <p className="notice" role="status">
          {invalidNatCount > 0 ? (
            <>
              <strong>
                {invalidNatCount}{' '}
                {invalidNatCount === 1
                  ? 'numerical answer is'
                  : 'numerical answers are'}{' '}
                incomplete or invalid
              </strong>{' '}
              and will be submitted as blank.{' '}
            </>
          ) : null}
          {blankCount > 0 ? (
            <>
              <strong>
                {blankCount}{' '}
                {blankCount === 1 ? 'question is' : 'questions are'} blank
              </strong>{' '}
              and will be counted as skipped.{' '}
            </>
          ) : null}
          Click <strong>Confirm &amp; submit</strong> to finish, or use the
          navigator to review them.
        </p>
      ) : null}

      <div className={styles.submitBar}>
        <span className="small muted">
          {answeredCount} of {activeQuestions.length} answered ·{' '}
          {isTimedMode
            ? `Timed (${markingLabel})${remainingMs !== null ? ` · ${formatCountdown(remainingMs)}` : ''}`
            : 'Untimed practice'}
        </span>
        <button
          type="submit"
          className={`button button-primary ${styles.submitAction}`}
          disabled={submitting}
        >
          <span>
            {submitting
              ? 'Checking answers…'
              : confirmingSkip && (blankCount > 0 || invalidNatCount > 0)
                ? 'Confirm & submit'
                : 'Submit answers'}
          </span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </form>
  );
}

export function MockTestResultsView({
  set,
  result,
  resultHeadingRef,
  missedFirst = true,
  retryError = null,
  onChangeMissedFirst,
  onRetryMissed,
  onPracticeAgain,
}: {
  set: ClientMockTestSet;
  result: MockTestDisplayResult;
  resultHeadingRef?: React.RefObject<HTMLHeadingElement | null>;
  missedFirst?: boolean;
  retryError?: string | null;
  onChangeMissedFirst?: (value: boolean) => void;
  onRetryMissed?: () => void;
  onPracticeAgain?: () => void;
}) {
  const questionById = new Map(set.questions.map((q) => [q.id, q]));
  const missedOrSkippedIds = [...result.retryQuestionIds];
  const orderedReview = missedFirst
    ? [
        ...result.review.filter((item) => item.status !== 'correct'),
        ...result.review.filter((item) => item.status === 'correct'),
      ]
    : result.review;
  const showOrderToggle =
    result.counts.correct > 0 && missedOrSkippedIds.length > 0;
  const hasMarks =
    typeof result.overallMarksScaled === 'number' &&
    typeof result.maxMarksScaled === 'number' &&
    typeof result.markingScale === 'number';

  return (
    <section aria-label="Practice results">
      <h1
        ref={resultHeadingRef}
        tabIndex={-1}
        className={styles.attemptHeading}
        style={{ marginBottom: 'var(--space-3)', fontSize: '1.35rem' }}
      >
        Practice results
      </h1>

      {hasMarks ? (
        <div
          className={styles.questionCard}
          style={{ marginBottom: 'var(--space-4)' }}
        >
          <div className={styles.questionTop}>
            <span className={styles.summaryLabel}>Total marks</span>
            {result.ruleLabel ? (
              <span className="small muted">Rule {result.ruleLabel}</span>
            ) : null}
          </div>
          <div className={styles.summaryValue}>
            {formatMarks(result.overallMarksScaled!, result.markingScale!)} /{' '}
            {formatMarks(result.maxMarksScaled!, result.markingScale!)} marks
          </div>
          {result.markingBreakdown ? (
            <p className="small muted" style={{ margin: 0 }}>
              {result.markingBreakdown}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className={styles.summaryGrid} role="status">
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Correct</span>
          <span className={styles.summaryValue}>{result.counts.correct}</span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Incorrect</span>
          <span className={styles.summaryValue}>{result.counts.incorrect}</span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Skipped</span>
          <span className={styles.summaryValue}>{result.counts.skipped}</span>
        </div>
      </div>

      {hasMarks && result.sectionScores && result.sectionScores.length > 0 ? (
        <div
          className={styles.questionStack}
          style={{ marginBottom: 'var(--space-4)' }}
          aria-label="Section scores"
        >
          {result.sectionScores.map((sec) => (
            <div key={sec.sectionId} className={styles.topicCard}>
              <div>
                <div className={styles.topicTitle}>{sec.label}</div>
                <div className="small muted">
                  {sec.qualifyingOnly
                    ? 'Qualifying only (excluded from overall score)'
                    : 'Counts toward overall score'}
                  {sec.qualifyingStatus
                    ? ` · ${sec.qualifyingStatus === 'qualified' ? 'Qualified' : 'Not qualified'}`
                    : ''}
                </div>
              </div>
              <strong>
                {formatMarks(sec.marksScaled, result.markingScale!)} /{' '}
                {formatMarks(sec.maxMarksScaled, result.markingScale!)}
              </strong>
            </div>
          ))}
        </div>
      ) : null}

      {!hasMarks ? (
        <p className="notice">
          Only correct, incorrect, and skipped counts are shown for untimed
          section and topic practice.
        </p>
      ) : null}

      {retryError ? (
        <p className="notice notice-error" role="alert">
          {retryError}
        </p>
      ) : null}

      <div className={styles.reviewControls}>
        {showOrderToggle && onChangeMissedFirst ? (
          <div
            className={styles.reviewOrderToggle}
            role="group"
            aria-label="Review order"
          >
            <button
              type="button"
              className="control-pill"
              aria-pressed={missedFirst}
              onClick={() => onChangeMissedFirst(true)}
            >
              Missed &amp; skipped first
            </button>
            <button
              type="button"
              className="control-pill"
              aria-pressed={!missedFirst}
              onClick={() => onChangeMissedFirst(false)}
            >
              Original order
            </button>
          </div>
        ) : null}
        {missedOrSkippedIds.length > 0 && onRetryMissed ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={onRetryMissed}
          >
            Retry {missedOrSkippedIds.length} missed &amp; skipped
          </button>
        ) : null}
      </div>

      <div className={styles.questionStack}>
        {orderedReview.map((item) => {
          const question = questionById.get(item.id);
          const statusClass =
            item.status === 'correct'
              ? styles.statusCorrect
              : item.status === 'incorrect'
                ? styles.statusIncorrect
                : styles.statusSkipped;
          const statusText =
            item.status === 'correct'
              ? 'Correct'
              : item.status === 'incorrect'
                ? 'Incorrect'
                : 'Skipped';

          return (
            <article key={item.id} className={styles.questionCard}>
              <div className={styles.questionTop}>
                <div className={styles.questionMeta}>
                  <span className={styles.questionNumber}>
                    Source Q{item.sourceQuestionNumber}
                  </span>
                  <span>{item.sectionLabel}</span>
                  <span>· {item.topicLabel}</span>
                </div>
                <span className={`${styles.statusBadge} ${statusClass}`}>
                  {statusText}
                  {typeof item.marksScaled === 'number' &&
                  typeof result.markingScale === 'number'
                    ? ` · ${item.marksScaled > 0 ? '+' : ''}${formatMarks(item.marksScaled, result.markingScale)} marks`
                    : ''}
                </span>
              </div>

              {question ? (
                <>
                  <p className={styles.prompt}>{question.prompt}</p>
                  <QuestionDiagram
                    diagramUrl={question.diagramUrl}
                    diagramSvg={question.diagramSvg}
                    diagramAlt={question.diagramAlt}
                    fallbackAlt={`Diagram for source question ${item.sourceQuestionNumber}`}
                  />
                </>
              ) : null}

              <div className={styles.reviewDetails}>
                {isNatQuestion(item) ? (
                  <>
                    <div className={styles.reviewRow}>
                      <span className={styles.reviewLabel}>Your answer:</span>
                      <span>{item.submittedText ?? 'Skipped'}</span>
                    </div>
                    <div className={styles.reviewRow}>
                      <span className={styles.reviewLabel}>
                        {item.natRange &&
                        item.natRange.min === item.natRange.max
                          ? 'Accepted value:'
                          : 'Accepted range:'}
                      </span>
                      <strong>
                        {item.natRange
                          ? item.natRange.min === item.natRange.max
                            ? String(item.natRange.min)
                            : `${item.natRange.min} to ${item.natRange.max}`
                          : 'Unavailable'}
                      </strong>
                    </div>
                  </>
                ) : (
                  <>
                    <div className={styles.reviewRow}>
                      <span className={styles.reviewLabel}>Your answer:</span>
                      <span>
                        {question ? (
                          item.selectedOptionIds?.length ? (
                            item.selectedOptionIds.map((id, idx) => (
                              <React.Fragment key={id}>
                                {idx > 0 ? ', ' : null}
                                <ReviewOptionValue
                                  question={question}
                                  optionId={id}
                                />
                              </React.Fragment>
                            ))
                          ) : (
                            <ReviewOptionValue
                              question={question}
                              optionId={item.selectedOptionId}
                            />
                          )
                        ) : (
                          item.selectedOptionIds?.join(', ') ||
                          item.selectedOptionId ||
                          'Skipped'
                        )}
                      </span>
                    </div>
                    <div className={styles.reviewRow}>
                      <span className={styles.reviewLabel}>
                        {item.acceptedOptionIds?.length
                          ? item.answerMatchMode === 'any'
                            ? 'Accepted answer:'
                            : 'Accepted options:'
                          : 'Correct answer:'}
                      </span>
                      <strong>
                        {question ? (
                          item.acceptedOptionIds?.length ? (
                            item.acceptedOptionIds.map((id, idx) => (
                              <React.Fragment key={id}>
                                {idx > 0
                                  ? item.answerMatchMode === 'any'
                                    ? ' or '
                                    : ', '
                                  : null}
                                <ReviewOptionValue
                                  question={question}
                                  optionId={id}
                                />
                              </React.Fragment>
                            ))
                          ) : (
                            <ReviewOptionValue
                              question={question}
                              optionId={item.derivedAnswerOptionId}
                            />
                          )
                        ) : item.acceptedOptionIds?.length ? (
                          item.acceptedOptionIds.join(
                            item.answerMatchMode === 'any' ? ' or ' : ', ',
                          )
                        ) : (
                          item.derivedAnswerOptionId
                        )}
                      </strong>
                    </div>
                  </>
                )}
                {item.explanation ? (
                  <div className={styles.reviewRow}>
                    <span className={styles.reviewLabel}>Explanation:</span>
                    <span>{item.explanation}</span>
                  </div>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

      <div className={styles.submitBar}>
        <Link
          href={`/mock-tests/${set.examKey}`}
          className="button button-secondary"
        >
          Back to {set.examName}
        </Link>
        {onPracticeAgain ? (
          <button
            type="button"
            className={`button button-primary ${styles.submitAction}`}
            onClick={onPracticeAgain}
          >
            <span>Practice full set again</span>
            <span aria-hidden="true">↺</span>
          </button>
        ) : null}
      </div>
    </section>
  );
}

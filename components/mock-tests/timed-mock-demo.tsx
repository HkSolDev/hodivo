'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { ClientMockTestSet } from '../../src/lib/mock-tests';
import type { TimedGroupWindow } from '../../src/lib/mock-test-rules';
import {
  MockTestResultsView,
  type MockTestDisplayResult,
} from './mock-test-practice';
import styles from './mock-tests.module.css';

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export async function coordinateFinalizeAfterSave(
  pendingSave: Promise<boolean> | null,
  runFinalize: () => Promise<void>,
  options?: { isAuto?: boolean },
): Promise<boolean> {
  if (pendingSave) {
    const saveOk = await pendingSave;
    if (!options?.isAuto && !saveOk) {
      return false;
    }
  }
  await runFinalize();
  return true;
}

export function TimedMockDemo() {
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [set, setSet] = useState<ClientMockTestSet | null>(null);
  const [groupWindows, setGroupWindows] = useState<readonly TimedGroupWindow[]>(
    [],
  );
  const [acceptedAnswers, setAcceptedAnswers] = useState<
    Record<string, string | null>
  >({});
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>(
    'idle',
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<MockTestDisplayResult | null>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const autoFinalizedRef = useRef(false);
  const finalizingRef = useRef(false);
  const pendingSaveRef = useRef<Promise<boolean> | null>(null);

  const finalizeAttempt = useCallback(
    async (targetAttemptId: string, options?: { isAuto?: boolean }) => {
      if (finalizingRef.current) return;
      finalizingRef.current = true;
      setLoading(true);
      setError(null);
      try {
        await coordinateFinalizeAfterSave(
          pendingSaveRef.current,
          async () => {
            const response = await fetch('/mock-tests/timed-demo/finalize', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ attemptId: targetAttemptId }),
            });
            if (!response.ok) {
              const body = (await response.json().catch(() => ({}))) as {
                error?: string;
              };
              throw new Error(body.error ?? 'Could not finalize timed demo.');
            }
            const graded = (await response.json()) as MockTestDisplayResult;
            setResult(graded);
            requestAnimationFrame(() => {
              resultHeadingRef.current?.scrollIntoView({
                block: 'start',
                behavior: 'smooth',
              });
              resultHeadingRef.current?.focus();
            });
          },
          options,
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Could not finalize timed demo.',
        );
      } finally {
        finalizingRef.current = false;
        setLoading(false);
      }
    },
    [],
  );

  // Resume existing attempt on reload via ?attemptId=...
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const existingId = params.get('attemptId');
    if (!existingId) return;

    setLoading(true);
    void fetch(
      `/mock-tests/timed-demo/attempt?attemptId=${encodeURIComponent(existingId)}`,
    )
      .then(async (res) => {
        if (!res.ok) throw new Error('Timed demo attempt expired.');
        return (await res.json()) as {
          attemptId: string;
          set: ClientMockTestSet;
          groupWindows: TimedGroupWindow[];
          acceptedAnswers: Record<string, string | null>;
          serverNowMs: number;
          result: MockTestDisplayResult | null;
        };
      })
      .then((data) => {
        setAttemptId(data.attemptId);
        setSet(data.set);
        setGroupWindows(data.groupWindows);
        setAcceptedAnswers(data.acceptedAnswers);
        setClockOffsetMs(data.serverNowMs - Date.now());
        setNowMs(Date.now());
        if (data.result) {
          setResult(data.result);
        }
      })
      .catch((err) => {
        setError(
          err instanceof Error ? err.message : 'Could not resume timed demo.',
        );
      })
      .finally(() => setLoading(false));
  }, []);

  // Tick every 500ms while active
  useEffect(() => {
    if (!attemptId || result) return;
    const timer = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(timer);
  }, [attemptId, result]);

  const serverNow = nowMs + clockOffsetMs;
  const activeGroup =
    groupWindows.find(
      (g) => serverNow >= g.opensAtMs && serverNow < g.closesAtMs,
    ) ?? null;
  const finalDeadlineMs =
    groupWindows.length > 0
      ? groupWindows[groupWindows.length - 1]!.closesAtMs
      : null;

  // Auto-finalize when final deadline passes
  useEffect(() => {
    if (
      !attemptId ||
      result ||
      finalDeadlineMs === null ||
      autoFinalizedRef.current
    ) {
      return;
    }
    if (serverNow >= finalDeadlineMs) {
      autoFinalizedRef.current = true;
      void finalizeAttempt(attemptId, { isAuto: true });
    }
  }, [attemptId, result, finalDeadlineMs, serverNow, finalizeAttempt]);

  const handleStart = async () => {
    setLoading(true);
    setError(null);
    autoFinalizedRef.current = false;
    try {
      const response = await fetch('/mock-tests/timed-demo/start', {
        method: 'POST',
      });
      if (!response.ok) {
        throw new Error('Could not start timed demo.');
      }
      const data = (await response.json()) as {
        attemptId: string;
        set: ClientMockTestSet;
        groupWindows: TimedGroupWindow[];
        acceptedAnswers: Record<string, string | null>;
        serverNowMs: number;
      };
      setAttemptId(data.attemptId);
      setSet(data.set);
      setGroupWindows(data.groupWindows);
      setAcceptedAnswers(data.acceptedAnswers);
      setClockOffsetMs(data.serverNowMs - Date.now());
      setNowMs(Date.now());
      setCurrentIndex(0);
      setResult(null);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('attemptId', data.attemptId);
        window.history.replaceState({}, '', url.toString());
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not start timed demo.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSaveOption = (questionId: string, optionId: string | null) => {
    if (!attemptId) return;
    setSaveState('saving');
    setError(null);
    const savePromise = (async (): Promise<boolean> => {
      try {
        const response = await fetch('/mock-tests/timed-demo/answer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ attemptId, questionId, optionId }),
        });
        const data = (await response.json().catch(() => ({}))) as {
          acceptedAnswers?: Record<string, string | null>;
          serverNowMs?: number;
          error?: string;
        };
        if (data.acceptedAnswers) {
          setAcceptedAnswers(data.acceptedAnswers);
        }
        if (typeof data.serverNowMs === 'number') {
          setClockOffsetMs(data.serverNowMs - Date.now());
        }
        if (!response.ok) {
          throw new Error(data.error ?? 'Could not save answer.');
        }
        setSaveState('saved');
        return true;
      } catch (err) {
        setSaveState('idle');
        setError(err instanceof Error ? err.message : 'Could not save answer.');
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

  if (result && set) {
    return (
      <MockTestResultsView
        set={set}
        result={result}
        resultHeadingRef={resultHeadingRef}
        onPracticeAgain={() => void handleStart()}
      />
    );
  }

  if (!attemptId || !set) {
    return (
      <section
        className={styles.setCard}
        aria-label="Timed demo illustrative questions"
      >
        <div className={styles.setCardHeader}>
          <span className="badge">Timed demo · Illustrative questions</span>
          <span className="small muted">30s / 30s / 20s clocks</span>
        </div>
        <h1 className={styles.setTitle}>Timed demo · Illustrative questions</h1>
        <p className="small muted">
          Local preview of Hodivo’s server-enforced shared section clocks:
          Section I (Maths + Reasoning, 30s), Section II (English, 30s), and
          Section III (Computer Knowledge qualifying, 20s). Reloading resumes
          the same server clock.
        </p>
        {error ? (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.setActions}>
          <Link href="/mock-tests" className="button button-secondary">
            Back to mock tests
          </Link>
          <button
            type="button"
            className={`button button-primary ${styles.startButton}`}
            disabled={loading}
            onClick={() => void handleStart()}
          >
            <span>{loading ? 'Starting…' : 'Start timed demo'}</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </section>
    );
  }

  const activeQuestions = activeGroup
    ? set.questions.filter((q) => activeGroup.sectionIds.includes(q.sectionId))
    : set.questions;
  const safeIndex = Math.min(
    currentIndex,
    Math.max(0, activeQuestions.length - 1),
  );
  const currentQuestion = activeQuestions[safeIndex];
  const selected = currentQuestion
    ? (acceptedAnswers[currentQuestion.id] ?? null)
    : null;

  return (
    <section aria-label={set.title}>
      <div className={styles.previewBanner}>
        <span>
          <strong>{set.title}</strong>
          {activeGroup ? ` · Group ${activeGroup.order}` : ' · Time expired'}
        </span>
        <span role="timer">
          {activeGroup
            ? `Remaining: ${formatCountdown(activeGroup.closesAtMs - serverNow)}`
            : '0:00'}
        </span>
      </div>

      {error ? (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      ) : null}

      {currentQuestion ? (
        <article className={styles.questionCard}>
          <div className={styles.questionTop}>
            <div className={styles.questionMeta}>
              <h1 className={styles.attemptHeading}>
                Question {safeIndex + 1} of {activeQuestions.length}
              </h1>
              <span>· {currentQuestion.sectionLabel}</span>
              {saveState === 'saving' ? <span>· Saving…</span> : null}
              {saveState === 'saved' ? <span>· Saved</span> : null}
            </div>
            {selected ? (
              <button
                type="button"
                className={styles.clearButton}
                onClick={() => void handleSaveOption(currentQuestion.id, null)}
              >
                Clear
              </button>
            ) : null}
          </div>

          <p className={styles.prompt}>{currentQuestion.prompt}</p>

          <fieldset
            className={styles.optionsList}
            aria-label={`Question ${safeIndex + 1} options`}
          >
            {currentQuestion.options.map((option) => (
              <button
                key={option.id}
                type="button"
                className={styles.optionButton}
                aria-pressed={selected === option.id}
                disabled={!activeGroup}
                onClick={() =>
                  void handleSaveOption(currentQuestion.id, option.id)
                }
              >
                <span className={styles.optionKey} aria-hidden="true">
                  {option.id.toUpperCase()}
                </span>
                <span>{option.text}</span>
              </button>
            ))}
          </fieldset>

          {activeQuestions.length > 1 ? (
            <div className={styles.pagerRow}>
              <button
                type="button"
                className="button button-secondary"
                disabled={safeIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              >
                ← Previous
              </button>
              <button
                type="button"
                className="button button-secondary"
                disabled={safeIndex === activeQuestions.length - 1}
                onClick={() =>
                  setCurrentIndex((i) =>
                    Math.min(activeQuestions.length - 1, i + 1),
                  )
                }
              >
                Next →
              </button>
            </div>
          ) : null}
        </article>
      ) : null}

      <div className={styles.submitBar}>
        <span className="small muted">
          Server-enforced section clocks · Locked groups cannot be edited
        </span>
        <button
          type="button"
          className={`button button-primary ${styles.submitAction}`}
          disabled={loading}
          onClick={() => void finalizeAttempt(attemptId)}
        >
          <span>{loading ? 'Finalizing…' : 'Finalize & view score'}</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </section>
  );
}

'use client';

import React from 'react';
import styles from './mock-tests.module.css';
import type { ClientMockTestSet } from '../../src/lib/mock-tests';
import { useAttemptState } from './player/use-attempt-state';
import { useResumeAttempt } from './player/use-resume-attempt';
import { useAttemptTimer } from './player/use-attempt-timer';
import { useQuestions } from './player/use-questions';
import { useAnswerSaving } from './player/use-answer-saving';
import { useSubmitAttempt } from './player/use-submit-attempt';
import { useStartAttempt } from './player/use-start-attempt';
import { AttemptHeader } from './player/attempt-header';
import { QuestionCard } from './player/question-card';
import { SubmitBar } from './player/submit-bar';
import { MockTestResultsView } from './results/results-view';

export {
  MockTestResultsView,
  type ScoredDisplayFields,
  type MockTestDisplayResult,
} from './results/results-view';

export function MockTestPractice({
  set,
  initialAttemptId,
}: {
  set: ClientMockTestSet;
  initialAttemptId?: string | null;
}) {
  const state = useAttemptState(set, initialAttemptId);
  useResumeAttempt(set, state, initialAttemptId);
  const timer = useAttemptTimer(set, state);
  const questions = useQuestions(set, state, timer.activeGroup);
  const saving = useAnswerSaving(set, state);
  const handleSubmit = useSubmitAttempt(set, state, questions, saving, timer);
  const { handleRetryMissed, handlePracticeAgain } = useStartAttempt(
    set,
    state,
    saving.clearAllNatTimers,
  );
  const { result, attemptQuestions, isTimedMode, starting, retryError } = state;
  const { currentQuestion, activeQuestions } = questions;

  if (state.resuming) return <p role="status">Loading your attempt…</p>;
  if (state.resumeError) {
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
        resultHeadingRef={state.resultHeadingRef}
        missedFirst={state.missedFirst}
        retryError={retryError}
        onChangeMissedFirst={state.setMissedFirst}
        onRetryMissed={() => void handleRetryMissed()}
        onPracticeAgain={() => void handlePracticeAgain()}
      />
    );
  }

  if (!state.attemptId) {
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
  return (
    <form onSubmit={handleSubmit} aria-label={set.title}>
      <AttemptHeader
        set={set}
        state={state}
        questions={questions}
        timer={timer}
      />
      <nav className={styles.navigator} aria-label="Question navigator">
        {activeQuestions.map((question, idx) => {
          const isCurrent = idx === state.currentIndex;
          const isAnswered = questions.isQuestionAnswered(question);
          return (
            <button
              key={question.id}
              type="button"
              className={styles.navPill}
              aria-current={isCurrent ? 'step' : undefined}
              data-answered={isAnswered ? 'true' : undefined}
              aria-label={`Question ${idx + 1}${isAnswered ? ', answered' : ', unanswered'}`}
              onClick={() => questions.jumpToQuestion(idx)}
            >
              {idx + 1}
            </button>
          );
        })}
      </nav>

      {state.error ? (
        <p className="notice notice-error" role="alert">
          {state.error}
        </p>
      ) : null}

      <QuestionCard
        currentQuestion={currentQuestion}
        questions={questions}
        saving={saving}
        state={state}
      />
      <SubmitBar state={state} questions={questions} timer={timer} />
    </form>
  );
}

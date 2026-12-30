import React from 'react';
import styles from '../mock-tests.module.css';
import { formatCountdown } from '../format-countdown';
import type { useAttemptTimer } from './use-attempt-timer';
import type { AttemptState } from './use-attempt-state';
import type { useQuestions } from './use-questions';
import { SubmitDialog } from './submit-dialog';

export function SubmitBar({
  state,
  questions,
  timer,
  paletteButton,
}: {
  state: AttemptState;
  questions: ReturnType<typeof useQuestions>;
  timer: ReturnType<typeof useAttemptTimer>;
  paletteButton: React.ReactNode;
}) {
  const { confirmingSkip, submitting, isTimedMode } = state;

  const { remainingMs, markingLabel } = timer;
  const {
    blankCount,
    markedCount,
    invalidNatCount,
    answeredCount,
    activeQuestions,
  } = questions;
  return (
    <>
      <div className={`${styles.submitBar} ${styles.practiceSubmitBar}`}>
        {paletteButton}
        <span className="small muted">
          {answeredCount} of {activeQuestions.length} answered
          {markedCount > 0 ? ` · ${markedCount} marked` : ''} ·{' '}
          {isTimedMode
            ? `${markingLabel ? `Timed (${markingLabel})` : 'Timed practice'}${remainingMs !== null ? ` · ${formatCountdown(remainingMs)}` : ''}`
            : 'Untimed practice'}
        </span>
        <button
          type="submit"
          className={`button button-primary ${styles.submitAction}`}
          disabled={submitting}
        >
          <span>{submitting ? 'Checking answers…' : 'Review & submit'}</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
      {confirmingSkip ? (
        <SubmitDialog
          answered={answeredCount}
          unanswered={blankCount}
          marked={markedCount}
          invalid={invalidNatCount}
          onBack={() => state.setConfirmingSkip(false)}
        />
      ) : null}
    </>
  );
}

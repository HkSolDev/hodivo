import React from 'react';
import styles from '../mock-tests.module.css';
import { formatCountdown } from '../format-countdown';
import type { useAttemptTimer } from './use-attempt-timer';
import type { AttemptState } from './use-attempt-state';
import type { useQuestions } from './use-questions';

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
  const needsConfirm = blankCount > 0 || invalidNatCount > 0 || markedCount > 0;
  return (
    <>
      {confirmingSkip && needsConfirm ? (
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
                {blankCount === 1 ? 'question is' : 'questions are'} unanswered
              </strong>{' '}
              and will be counted as skipped.{' '}
            </>
          ) : null}
          {markedCount > 0 ? (
            <>
              <strong>
                {markedCount}{' '}
                {markedCount === 1 ? 'question is' : 'questions are'} marked for
                review
              </strong>
              .{' '}
            </>
          ) : null}
          Click <strong>Confirm &amp; submit</strong> to finish, or use the
          question list to review them.
        </p>
      ) : null}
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
          <span>
            {submitting
              ? 'Checking answers…'
              : confirmingSkip && needsConfirm
                ? 'Confirm & submit'
                : 'Review & submit'}
          </span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </>
  );
}

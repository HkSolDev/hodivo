import React from 'react';
import { SaveStatus } from './save-status';
import styles from '../mock-tests.module.css';
import type { ClientMockTestSet } from '../../../src/lib/mock-tests';
import { formatCountdown } from '../format-countdown';
import {
  formatFiveMinuteWarning,
  type useAttemptTimer,
} from './use-attempt-timer';
import type { AttemptState } from './use-attempt-state';
import type { useQuestions } from './use-questions';

export function AttemptHeader({
  set,
  state,
  questions,
  timer,
  paletteButton,
  languageSwitch,
}: {
  set: ClientMockTestSet;
  state: AttemptState;
  questions: ReturnType<typeof useQuestions>;
  timer: ReturnType<typeof useAttemptTimer>;
  paletteButton: React.ReactNode;
  languageSwitch?: React.ReactNode;
}) {
  const { isRetryAttempt, isTimedMode, groupWindows } = state;

  const {
    activeGroupMeta,
    activeGroup,
    remainingMs,
    fiveMinuteWarning,
    warningAnnouncement,
    markingLabel,
  } = timer;
  const { answeredCount, activeQuestions } = questions;
  const sectionIndex = groupWindows.findIndex(
    (win) => win.groupId === activeGroup?.groupId,
  );
  // "Section I (Reasoning)" reads as "Reasoning"; the number is already shown.
  const sectionName = activeGroupMeta?.label.replace(/^[^(]*\((.+)\)$/, '$1');
  const showSection = isTimedMode && sectionIndex >= 0 && sectionName;
  return (
    <>
      {/* Kept mounted so screen readers announce the 5-minute warning once on change. */}
      <span className="sr-only" role="alert" aria-atomic="true">
        {warningAnnouncement ?? ''}
      </span>
      <div className={styles.previewBanner}>
        {paletteButton}
        <span className={styles.bannerTitle}>
          <strong>{set.title}</strong>
          {isRetryAttempt ? ' · Retry wrong answers' : ''}
          {showSection
            ? ''
            : isTimedMode
              ? ` · ${markingLabel ? `Timed (${markingLabel})` : 'Timed practice'}`
              : ' · Untimed practice'}
        </span>
        {languageSwitch}
        <SaveStatus status={state.saveStatus} />
        <span className={styles.answered}>
          {answeredCount}
          <span className={styles.longLabel}>
            {' '}
            of {activeQuestions.length}
          </span>{' '}
          answered
        </span>
        {isTimedMode && remainingMs !== null ? (
          <span
            role="timer"
            className={`${styles.timer} ${
              remainingMs <= 60_000
                ? styles.timerUrgent
                : fiveMinuteWarning
                  ? styles.timerWarning
                  : ''
            }`}
          >
            <span aria-hidden="true">⏱</span>
            <span className="sr-only">Remaining: </span>
            {formatCountdown(remainingMs)}
          </span>
        ) : null}
        {showSection ? (
          <span className={styles.sectionLine} aria-live="polite">
            Section {sectionIndex + 1} of {groupWindows.length} ·{' '}
            <strong>{sectionName}</strong>
          </span>
        ) : null}
      </div>
      {fiveMinuteWarning ? (
        <p className={`notice ${styles.timeWarningNotice}`}>
          <strong>5-minute warning:</strong>{' '}
          {formatFiveMinuteWarning(remainingMs, activeGroupMeta?.label)}
        </p>
      ) : null}
    </>
  );
}

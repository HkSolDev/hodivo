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
}: {
  set: ClientMockTestSet;
  state: AttemptState;
  questions: ReturnType<typeof useQuestions>;
  timer: ReturnType<typeof useAttemptTimer>;
  paletteButton: React.ReactNode;
}) {
  const { isRetryAttempt, isTimedMode, groupWindows } = state;

  const {
    activeGroupMeta,
    activeGroup,
    remainingMs,
    fiveMinuteWarning,
    warningAnnouncement,
    markingLabel,
    serverNow,
  } = timer;
  const { answeredCount, activeQuestions } = questions;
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
          {isTimedMode
            ? ` · ${activeGroupMeta?.label ?? (markingLabel ? `Timed (${markingLabel})` : 'Timed practice')}`
            : ' · Untimed practice'}
        </span>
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
      </div>
      {fiveMinuteWarning ? (
        <p className={`notice ${styles.timeWarningNotice}`}>
          <strong>5-minute warning:</strong>{' '}
          {formatFiveMinuteWarning(remainingMs, activeGroupMeta?.label)}
        </p>
      ) : null}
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
              <span
                key={win.groupId}
                className="badge"
                data-current={isCurrent || undefined}
              >
                {groupMeta?.label ?? `Group ${win.order}`}: {statusText}
              </span>
            );
          })}
        </div>
      ) : null}
    </>
  );
}

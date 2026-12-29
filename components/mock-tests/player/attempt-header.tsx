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
}: {
  set: ClientMockTestSet;
  state: AttemptState;
  questions: ReturnType<typeof useQuestions>;
  timer: ReturnType<typeof useAttemptTimer>;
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
        <span>
          <strong>{set.title}</strong>
          {isRetryAttempt ? ' · Retry missed & skipped' : ''}
          {isTimedMode
            ? ` · ${activeGroupMeta?.label ?? (markingLabel ? `Timed (${markingLabel})` : 'Timed practice')}`
            : ' · Untimed practice'}
        </span>
        <SaveStatus status={state.saveStatus} />
        {isTimedMode && remainingMs !== null ? (
          <span
            role="timer"
            className={fiveMinuteWarning ? styles.timerWarning : undefined}
          >
            Remaining: {formatCountdown(remainingMs)} · {answeredCount} of{' '}
            {activeQuestions.length} answered
          </span>
        ) : (
          <span>
            {answeredCount} of {activeQuestions.length} answered
          </span>
        )}
      </div>
      {fiveMinuteWarning ? (
        <p className={`notice ${styles.timeWarningNotice}`}>
          <strong>5-minute warning:</strong>{' '}
          {warningAnnouncement ??
            formatFiveMinuteWarning(remainingMs, activeGroupMeta?.label)}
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
              <span key={win.groupId} className="badge">
                {groupMeta?.label ?? `Group ${win.order}`}: {statusText}
              </span>
            );
          })}
        </div>
      ) : null}
    </>
  );
}

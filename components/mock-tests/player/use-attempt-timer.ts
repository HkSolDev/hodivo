import { useEffect, useRef, useState } from 'react';
import type { AttemptState } from './use-attempt-state';
import type { ClientMockTestSet } from '../../../src/lib/mock-tests';

export const FIVE_MINUTE_WARNING_MS = 5 * 60 * 1000;

export function isFiveMinuteWarningActive(
  isTimedMode: boolean,
  remainingMs: number | null,
): boolean {
  return (
    isTimedMode &&
    remainingMs !== null &&
    remainingMs > 0 &&
    remainingMs <= FIVE_MINUTE_WARNING_MS
  );
}

export function formatFiveMinuteWarning(
  remainingMs: number | null,
  groupLabel?: string,
): string {
  const scope = groupLabel ? ` in ${groupLabel}` : '';
  const prefix =
    remainingMs !== null && remainingMs <= 4 * 60 * 1000
      ? 'Less than 5 minutes'
      : '5 minutes';
  return `${prefix} remaining${scope}.`;
}

export function useAttemptTimer(set: ClientMockTestSet, state: AttemptState) {
  const {
    attemptId,
    setCurrentIndex,
    setConfirmingSkip,
    result,
    groupWindows,
    serverDeadlineMs,
    clockOffsetMs,
    nowMs,
    setNowMs,
    isTimedMode,
  } = state;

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
  const warningKey =
    isTimedMode && attemptId && !result
      ? `${attemptId}:${activeGroup?.groupId ?? 'overall'}`
      : null;
  const fiveMinuteWarning =
    warningKey !== null && isFiveMinuteWarningActive(isTimedMode, remainingMs);
  // Keyed per attempt and timed group so clock jitter cannot re-announce.
  const warnedKeyRef = useRef<string | null>(null);
  const [warningAnnouncement, setWarningAnnouncement] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (!warningKey) {
      warnedKeyRef.current = null;
      setWarningAnnouncement((prev) => (prev === null ? prev : null));
      return;
    }
    if (warnedKeyRef.current && warnedKeyRef.current !== warningKey) {
      warnedKeyRef.current = null;
      setWarningAnnouncement((prev) => (prev === null ? prev : null));
    }
    if (fiveMinuteWarning && warnedKeyRef.current !== warningKey) {
      warnedKeyRef.current = warningKey;
      setWarningAnnouncement(
        formatFiveMinuteWarning(remainingMs, activeGroupMeta?.label),
      );
    }
  }, [warningKey, fiveMinuteWarning, activeGroupMeta?.label]);

  // Practice is count-only, so it must not claim exam marks.
  const markingLabel =
    set.kind === 'source-paper' ? (set.markingLabel ?? '+3/−1') : null;
  return {
    activeGroup,
    activeGroupMeta,
    finalDeadlineMs,
    remainingMs,
    fiveMinuteWarning,
    warningAnnouncement,
    markingLabel,
    serverNow,
  };
}

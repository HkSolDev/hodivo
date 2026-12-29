import { useEffect } from 'react';
import type { AttemptState } from './use-attempt-state';
import type { ClientMockTestSet } from '../../../src/lib/mock-tests';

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
  // Practice is count-only, so it must not claim exam marks.
  const markingLabel =
    set.kind === 'source-paper' ? (set.markingLabel ?? '+3/−1') : null;
  return {
    activeGroup,
    activeGroupMeta,
    finalDeadlineMs,
    remainingMs,
    markingLabel,
    serverNow,
  };
}

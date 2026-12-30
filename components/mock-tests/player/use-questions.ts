import type { AttemptState } from './use-attempt-state';
import type {
  ClientMockQuestion,
  ClientMockTestSet,
} from '../../../src/lib/mock-tests';
import {
  isNatQuestion,
  normalizeNatInput,
  parseNatAnswer,
} from '../../../src/lib/mock-test-nat';
import type { TimedGroupWindow } from '../../../src/lib/mock-test-rules';
import { useQuestionTime } from './question-time';

export function useQuestions(
  set: ClientMockTestSet,
  state: AttemptState,
  activeGroup: TimedGroupWindow | null,
) {
  const {
    activeIds,
    attemptQuestions,
    currentIndex,
    setCurrentIndex,
    answers,
    markedIds,
    natDrafts,
    setConfirmingSkip,
    questionHeadingRef,
    isTimedMode,
  } = state;

  const allAttemptQuestions = activeIds
    .map((id) => (attemptQuestions ?? set.questions).find((q) => q.id === id))
    .filter((q): q is ClientMockQuestion => Boolean(q));
  const activeQuestions =
    isTimedMode && activeGroup
      ? allAttemptQuestions.filter((q) =>
          activeGroup.sectionIds.includes(q.sectionId),
        )
      : allAttemptQuestions;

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

  const markedSet = new Set(markedIds);
  const isQuestionMarked = (question: ClientMockQuestion): boolean =>
    markedSet.has(question.id);

  const safeIndex = Math.min(
    currentIndex,
    Math.max(0, activeQuestions.length - 1),
  );
  const currentQuestion = activeQuestions[safeIndex] ?? activeQuestions[0];
  useQuestionTime(state, currentQuestion?.id ?? null);
  const answeredCount = activeQuestions.filter(isQuestionAnswered).length;
  const markedCount = activeQuestions.filter(isQuestionMarked).length;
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

  return {
    allAttemptQuestions,
    activeQuestions,
    currentQuestion,
    answeredCount,
    markedCount,
    blankCount,
    invalidNatCount,
    isQuestionAnswered,
    isQuestionMarked,
    jumpToQuestion,
  };
}

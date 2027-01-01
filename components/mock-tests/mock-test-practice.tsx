'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import styles from './palette/palette.module.css';
import { PaletteTrigger, QuestionPalette } from './palette/question-palette';
import { useVisited } from './palette/use-visited';
import type {
  ClientMockTestSet,
  MockTestSetSummary,
} from '../../src/lib/mock-tests';
import { useAttemptState } from './player/use-attempt-state';
import { useResumeAttempt } from './player/use-resume-attempt';
import { useAttemptTimer } from './player/use-attempt-timer';
import { useQuestions } from './player/use-questions';
import { useAnswerSaving } from './player/use-answer-saving';
import { useSubmitAttempt } from './player/use-submit-attempt';
import { useStartAttempt } from './player/use-start-attempt';
import { AttemptHeader } from './player/attempt-header';
import { QuestionCard } from './player/question-card';
import { useQuestionLanguage } from './player/use-question-language';
import { PillRow } from '../ui/pill-row';
import mockStyles from './mock-tests.module.css';
import { SubmitBar } from './player/submit-bar';
import { MockTestResultsView } from './results/results-view';
import { SaveAndExit } from './player/save-and-exit';
import type { OpenAttempt } from '../../src/lib/mock-history';
import { StartScreen } from './setup/start-screen';
import { sectionsOf, type SectionChoice } from './setup/setup-choices';
import { AttemptSkeleton } from './attempt-skeleton';

export {
  MockTestResultsView,
  type ScoredDisplayFields,
  type MockTestDisplayResult,
} from './results/results-view';

export function MockTestPractice({
  set: summary,
  initialAttemptId,
  examSections,
  openAttempt,
}: {
  set: ClientMockTestSet | MockTestSetSummary;
  initialAttemptId?: string | null;
  examSections?: readonly SectionChoice[];
  openAttempt?: OpenAttempt | null;
}) {
  const set = 'questions' in summary ? summary : { ...summary, questions: [] };
  const dialog = React.useRef<HTMLDialogElement>(null);
  // Back restores the first render's props, so the address is checked too.
  // Read once: starting an attempt rewrites the address while mounted.
  const searchParams = useSearchParams();
  const [resumeId] = React.useState(
    () => searchParams?.get('attemptId') || initialAttemptId || null,
  );
  const state = useAttemptState(set, resumeId);
  useResumeAttempt(set, state, resumeId);
  const timer = useAttemptTimer(set, state);
  const questions = useQuestions(set, state, timer.activeGroup);
  const saving = useAnswerSaving(set, state);
  const handleSubmit = useSubmitAttempt(set, state, questions, saving, timer);
  const ownSections =
    'sections' in summary ? summary.sections : sectionsOf(summary.questions);
  const sections = examSections ?? ownSections;
  const { handleRetryMissed, handlePracticeAgain, handleRestart } =
    useStartAttempt(set, state, saving.clearAllNatTimers, sections);
  const { result, attemptQuestions, isTimedMode, starting, retryError } = state;
  const { currentQuestion, activeQuestions } = questions;
  const title = state.attemptTitle ?? set.title;
  const visited = useVisited(state.attemptId, currentQuestion?.id ?? null);
  const text = useQuestionLanguage(currentQuestion);
  // The switch shows only when this attempt has a second language to offer.
  const hasHindi = activeQuestions.some((q) => q.translations?.hi);

  if (state.resuming) {
    return <AttemptSkeleton label="Loading your attempt…" />;
  }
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
        attemptId={state.attemptId}
        resultHeadingRef={state.resultHeadingRef}
        missedFirst={state.missedFirst}
        retryError={retryError}
        starting={starting}
        onChangeMissedFirst={state.setMissedFirst}
        onRetryMissed={() => void handleRetryMissed()}
        onPracticeAgain={() => void handleRestart()}
      />
    );
  }

  if (!state.attemptId) {
    return (
      <StartScreen
        set={summary}
        sections={sections}
        isTimedMode={isTimedMode}
        starting={starting}
        error={retryError}
        onStart={(setup) => void handlePracticeAgain(setup)}
        openAttempt={openAttempt}
      />
    );
  }

  if (!currentQuestion) return null;
  const current = Math.min(state.currentIndex + 1, activeQuestions.length);

  return (
    <form
      onSubmit={handleSubmit}
      aria-label={title}
      // layout.css hides the phone bottom bar while this is on the page.
      data-mock-test-running
    >
      <SaveAndExit
        examKey={set.examKey}
        timed={isTimedMode}
        flush={saving.flush}
        onUnsaved={() =>
          state.setError(
            'Some answers are not saved. Check your connection, or press Save and exit again to leave without them.',
          )
        }
      />
      <AttemptHeader
        set={{ ...set, title }}
        state={state}
        questions={questions}
        timer={timer}
        paletteButton={
          <PaletteTrigger
            dialog={dialog}
            current={current}
            total={activeQuestions.length}
          />
        }
        languageSwitch={
          hasHindi ? (
            <PillRow
              label="My language"
              className={mockStyles.languageSwitch!}
              value={text.language}
              options={[
                { value: 'en', label: 'English' },
                { value: 'hi', label: 'हिंदी' },
              ]}
              onSelect={text.chooseLanguage}
            />
          ) : null
        }
      />
      <div className={styles.layout}>
        <div className={styles.questionColumn}>
          {state.error ? (
            <p className="notice notice-error" role="alert">
              {state.error}
            </p>
          ) : null}

          <QuestionCard
            currentQuestion={text.shown ?? currentQuestion}
            language={text.shownLanguage}
            englishToggle={
              text.translated
                ? { peeking: text.peeking, toggle: text.toggleEnglish }
                : null
            }
            questions={questions}
            saving={saving}
            state={state}
          />
          <SubmitBar state={state} questions={questions} timer={timer} />
        </div>
        <QuestionPalette
          dialog={dialog}
          current={current}
          items={activeQuestions.map((question, index) => ({
            number: index + 1,
            answered: questions.isQuestionAnswered(question),
            marked: questions.isQuestionMarked(question),
            visited: visited.has(question.id),
          }))}
          onSelect={(number) => questions.jumpToQuestion(number - 1)}
        />
      </div>
    </form>
  );
}

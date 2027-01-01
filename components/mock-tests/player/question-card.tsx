import React from 'react';
import type { ClientMockQuestion } from '../../../src/lib/mock-tests';
import styles from '../mock-tests.module.css';
import { QuestionDiagram } from '../question-diagram';
import { FlagIcon } from '../palette/flag-icon';
import { isNatQuestion } from '../../../src/lib/mock-test-nat';
import type { AttemptState } from './use-attempt-state';
import type { useQuestions } from './use-questions';
import type { useAnswerSaving } from './use-answer-saving';
import { NatAnswerInput } from './nat-answer-input';
import { OptionInputs } from './option-inputs';

export function QuestionCard({
  currentQuestion,
  questions,
  saving,
  state,
  language,
  englishToggle,
}: {
  currentQuestion: ClientMockQuestion;
  language: string;
  englishToggle: { peeking: boolean; toggle: () => void } | null;
  questions: ReturnType<typeof useQuestions>;
  saving: ReturnType<typeof useAnswerSaving>;
  state: AttemptState;
}) {
  const { currentIndex, questionHeadingRef, natDrafts, answers } = state;

  const { activeQuestions, isQuestionMarked, jumpToQuestion } = questions;
  const { clearOption, handleNatChange, selectOption, toggleMark } = saving;
  const selected = answers[currentQuestion.id] ?? null;
  const isMarked = isQuestionMarked(currentQuestion);
  const hasAnswer = isNatQuestion(currentQuestion)
    ? (natDrafts[currentQuestion.id]?.length ?? 0) > 0 ||
      Boolean(selected?.length)
    : Boolean(selected?.length);
  return (
    <article className={`${styles.questionCard} ${styles.attemptCard}`}>
      <div className={styles.questionTop}>
        <div className={styles.questionMeta}>
          <h1
            ref={questionHeadingRef}
            tabIndex={-1}
            className={styles.attemptHeading}
          >
            Question {currentIndex + 1} of {activeQuestions.length}
          </h1>
          <span>· {currentQuestion.sectionLabel}</span>
          <span>· {currentQuestion.topicLabel}</span>
        </div>
        <div className={styles.questionActions}>
          <button
            type="button"
            className={styles.markButton}
            aria-pressed={isMarked}
            onClick={() => toggleMark(currentQuestion.id, !isMarked)}
          >
            <FlagIcon filled={isMarked} size={14} />
            <span>
              {isMarked ? 'Marked' : 'Mark'}
              <span className={styles.longLabel}> for review</span>
            </span>
          </button>
          {hasAnswer ? (
            <button
              type="button"
              className={styles.clearButton}
              onClick={() => clearOption(currentQuestion.id)}
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {englishToggle ? (
        <button
          type="button"
          className={`control-pill control-pill-tint ${styles.englishToggle}`}
          aria-pressed={englishToggle.peeking}
          lang={englishToggle.peeking ? 'hi' : undefined}
          onClick={englishToggle.toggle}
        >
          {englishToggle.peeking ? 'हिंदी में देखें' : 'See in English'}
        </button>
      ) : null}
      <p className={styles.prompt} lang={language}>
        {currentQuestion.prompt}
      </p>
      <QuestionDiagram
        diagramUrl={currentQuestion.diagramUrl}
        diagramSvg={currentQuestion.diagramSvg}
        diagramAlt={currentQuestion.diagramAlt}
        fallbackAlt={`Diagram for question ${currentIndex + 1}`}
      />

      {isNatQuestion(currentQuestion) ? (
        <NatAnswerInput
          questionId={currentQuestion.id}
          questionNumber={currentIndex + 1}
          value={
            natDrafts[currentQuestion.id] ??
            (typeof selected === 'string' ? selected : '')
          }
          onChange={(nextValue) =>
            handleNatChange(currentQuestion.id, nextValue)
          }
        />
      ) : (
        <OptionInputs
          language={language}
          currentQuestion={currentQuestion}
          currentIndex={currentIndex}
          selected={selected}
          selectOption={selectOption}
        />
      )}

      <div className={styles.pagerRow}>
        <button
          type="button"
          className="button button-secondary"
          disabled={currentIndex === 0}
          onClick={() => jumpToQuestion(currentIndex - 1)}
        >
          ← Previous
        </button>
        <button
          type="button"
          className="button button-secondary"
          disabled={currentIndex === activeQuestions.length - 1}
          onClick={() => jumpToQuestion(currentIndex + 1)}
        >
          Next →
        </button>
      </div>
    </article>
  );
}

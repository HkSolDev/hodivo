import React from 'react';
import type { ClientMockQuestion } from '../../../src/lib/mock-tests';
import styles from '../mock-tests.module.css';
import { QuestionDiagram } from '../question-diagram';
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
}: {
  currentQuestion: ClientMockQuestion;
  questions: ReturnType<typeof useQuestions>;
  saving: ReturnType<typeof useAnswerSaving>;
  state: AttemptState;
}) {
  const { currentIndex, questionHeadingRef, natDrafts, answers } = state;

  const { activeQuestions, jumpToQuestion } = questions;
  const { clearOption, handleNatChange, selectOption } = saving;
  const selected = answers[currentQuestion.id] ?? null;
  return (
    <article className={styles.questionCard}>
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
        {(
          isNatQuestion(currentQuestion)
            ? (natDrafts[currentQuestion.id]?.length ?? 0) > 0 ||
              Boolean(selected?.length)
            : Boolean(selected?.length)
        ) ? (
          <button
            type="button"
            className={styles.clearButton}
            onClick={() => clearOption(currentQuestion.id)}
          >
            Clear
          </button>
        ) : null}
      </div>

      <p className={styles.prompt}>{currentQuestion.prompt}</p>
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

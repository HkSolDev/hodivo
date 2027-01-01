import React from 'react';
import styles from '../mock-tests.module.css';
import { resolveDiagramImageSrc } from '../../../src/lib/mock-test-diagrams';
import { QuestionDiagram } from '../question-diagram';
import type {
  ClientMockQuestion,
  MockTestAnswer,
} from '../../../src/lib/mock-tests';

export function OptionInputs({
  currentQuestion,
  currentIndex,
  selected,
  selectOption,
  language,
}: {
  language: string;
  currentQuestion: ClientMockQuestion;
  currentIndex: number;
  selected: MockTestAnswer;
  selectOption: (questionId: string, optionId: MockTestAnswer) => void;
}) {
  return (
    <fieldset
      className={styles.optionsList}
      aria-label={`Question ${currentIndex + 1} options`}
    >
      <legend>
        {currentQuestion.allowsMultiple
          ? 'Select all that apply'
          : 'Select one answer'}
      </legend>
      {currentQuestion.options.map((option) => {
        const selectedIds = Array.isArray(selected) ? selected : [];
        const isSelected = currentQuestion.allowsMultiple
          ? selectedIds.includes(option.id)
          : selected === option.id;
        const optionDiagramSrc = resolveDiagramImageSrc(option);
        const hasText = option.text.trim().length > 0;
        const optionAriaLabel = !hasText
          ? `Option ${option.id.toUpperCase()}: ${option.diagramAlt?.trim() || 'Diagram option'}`
          : undefined;
        return (
          <button
            key={option.id}
            type="button"
            className={styles.optionButton}
            role={currentQuestion.allowsMultiple ? 'checkbox' : undefined}
            aria-label={optionAriaLabel}
            aria-checked={
              currentQuestion.allowsMultiple ? isSelected : undefined
            }
            aria-pressed={
              currentQuestion.allowsMultiple ? undefined : isSelected
            }
            onClick={() =>
              selectOption(
                currentQuestion.id,
                currentQuestion.allowsMultiple
                  ? isSelected
                    ? selectedIds.filter((id) => id !== option.id)
                    : [...selectedIds, option.id]
                  : option.id,
              )
            }
          >
            <span className={styles.optionKey} aria-hidden="true">
              {option.id.toUpperCase()}
            </span>
            <span className={styles.optionContent} lang={language}>
              {hasText ? <span>{option.text}</span> : null}
              {optionDiagramSrc ? (
                <QuestionDiagram
                  diagramUrl={option.diagramUrl}
                  diagramSvg={option.diagramSvg}
                  diagramAlt={option.diagramAlt}
                  fallbackAlt={`Option ${option.id.toUpperCase()} diagram`}
                  variant="option"
                />
              ) : null}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}

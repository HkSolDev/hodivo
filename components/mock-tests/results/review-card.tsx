import React from 'react';
import styles from '../mock-tests.module.css';
import type {
  MockQuestionReview,
  ClientMockQuestion,
} from '../../../src/lib/mock-tests';
import { QuestionDiagram } from '../question-diagram';
import { formatCountdown } from '../format-countdown';
import { formatMarks } from '../../../src/lib/mock-test-display';
import { ReviewAnswers } from './review-answers';
import { QuestionHelp } from '../ai/question-help';

export function ReviewCard({
  item,
  question,
  markingScale,
  timeSeconds,
  help,
}: {
  item: MockQuestionReview;
  question: ClientMockQuestion | undefined;
  markingScale?: number | null;
  timeSeconds?: number | null;
  /** Given only for a saved, submitted attempt. */
  help?: { examKey: string; setSlug: string; attemptId: string };
}) {
  const statusClass =
    item.status === 'correct'
      ? styles.statusCorrect
      : item.status === 'incorrect'
        ? styles.statusIncorrect
        : styles.statusSkipped;
  const statusText =
    item.status === 'correct'
      ? 'Correct'
      : item.status === 'incorrect'
        ? 'Incorrect'
        : 'Skipped';

  return (
    <article
      className={`${styles.questionCard} ${styles.reviewCard}`}
      data-status={item.status}
    >
      <div className={styles.questionTop}>
        <div className={styles.questionMeta}>
          <span className={styles.questionNumber}>
            Source Q{item.sourceQuestionNumber}
          </span>
          <span>{item.sectionLabel}</span>
          <span>· {item.topicLabel}</span>
          {typeof timeSeconds === 'number' &&
          Number.isSafeInteger(timeSeconds) &&
          timeSeconds >= 0 ? (
            <span>· Time {formatCountdown(timeSeconds * 1000)}</span>
          ) : null}
        </div>
        <span className={`${styles.statusBadge} ${statusClass}`}>
          {item.status === 'skipped' ? null : (
            <span aria-hidden="true">
              {item.status === 'correct' ? '✓ ' : '✗ '}
            </span>
          )}
          {statusText}
          {typeof item.marksScaled === 'number' &&
          typeof markingScale === 'number'
            ? ` · ${item.marksScaled > 0 ? '+' : ''}${formatMarks(item.marksScaled, markingScale)} marks`
            : ''}
        </span>
      </div>

      {question ? (
        <>
          <p className={styles.prompt}>{question.prompt}</p>
          <QuestionDiagram
            diagramUrl={question.diagramUrl}
            diagramSvg={question.diagramSvg}
            diagramAlt={question.diagramAlt}
            fallbackAlt={`Diagram for source question ${item.sourceQuestionNumber}`}
          />
        </>
      ) : null}

      <ReviewAnswers item={item} question={question} />
      {help && question ? (
        <QuestionHelp
          {...help}
          question={question}
          picked={
            item.selectedOptionIds ??
            (item.selectedOptionId ? [item.selectedOptionId] : [])
          }
        />
      ) : null}
    </article>
  );
}

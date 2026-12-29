import React from 'react';
import styles from '../mock-tests.module.css';
import type {
  MockQuestionReview,
  ClientMockQuestion,
} from '../../../src/lib/mock-tests';
import { QuestionDiagram } from '../question-diagram';
import { formatMarks } from './format-marks';
import { ReviewAnswers } from './review-answers';

export function ReviewCard({
  item,
  question,
  markingScale,
}: {
  item: MockQuestionReview;
  question: ClientMockQuestion | undefined;
  markingScale?: number | null;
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
    <article className={styles.questionCard}>
      <div className={styles.questionTop}>
        <div className={styles.questionMeta}>
          <span className={styles.questionNumber}>
            Source Q{item.sourceQuestionNumber}
          </span>
          <span>{item.sectionLabel}</span>
          <span>· {item.topicLabel}</span>
        </div>
        <span className={`${styles.statusBadge} ${statusClass}`}>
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
    </article>
  );
}

import React from 'react';
import styles from '../mock-tests.module.css';
import type {
  MockQuestionReview,
  ClientMockQuestion,
} from '../../../src/lib/mock-tests';
import { isNatQuestion } from '../../../src/lib/mock-test-nat';
import { ReviewOptionValue } from './review-option-value';

export function ReviewAnswers({
  item,
  question,
}: {
  item: MockQuestionReview;
  question: ClientMockQuestion | undefined;
}) {
  return (
    <div className={styles.reviewDetails}>
      {isNatQuestion(item) ? (
        <>
          <div className={styles.reviewRow} data-row="yours">
            <span className={styles.reviewLabel}>Your answer:</span>
            <span>{item.submittedText ?? 'Skipped'}</span>
          </div>
          <div className={styles.reviewRow} data-row="key">
            <span className={styles.reviewLabel}>
              {item.natRange && item.natRange.min === item.natRange.max
                ? 'Accepted value:'
                : 'Accepted range:'}
            </span>
            <strong>
              {item.natRange
                ? item.natRange.min === item.natRange.max
                  ? String(item.natRange.min)
                  : `${item.natRange.min} to ${item.natRange.max}`
                : 'Unavailable'}
            </strong>
          </div>
        </>
      ) : (
        <>
          <div className={styles.reviewRow} data-row="yours">
            <span className={styles.reviewLabel}>Your answer:</span>
            <span>
              {question ? (
                item.selectedOptionIds?.length ? (
                  item.selectedOptionIds.map((id, idx) => (
                    <React.Fragment key={id}>
                      {idx > 0 ? ', ' : null}
                      <ReviewOptionValue question={question} optionId={id} />
                    </React.Fragment>
                  ))
                ) : (
                  <ReviewOptionValue
                    question={question}
                    optionId={item.selectedOptionId}
                  />
                )
              ) : (
                item.selectedOptionIds?.join(', ') ||
                item.selectedOptionId ||
                'Skipped'
              )}
            </span>
          </div>
          <div className={styles.reviewRow} data-row="key">
            <span className={styles.reviewLabel}>
              {item.acceptedOptionIds?.length
                ? item.answerMatchMode === 'any'
                  ? 'Accepted answer:'
                  : 'Accepted options:'
                : 'Correct answer:'}
            </span>
            <strong>
              {question ? (
                item.acceptedOptionIds?.length ? (
                  item.acceptedOptionIds.map((id, idx) => (
                    <React.Fragment key={id}>
                      {idx > 0
                        ? item.answerMatchMode === 'any'
                          ? ' or '
                          : ', '
                        : null}
                      <ReviewOptionValue question={question} optionId={id} />
                    </React.Fragment>
                  ))
                ) : (
                  <ReviewOptionValue
                    question={question}
                    optionId={item.derivedAnswerOptionId}
                  />
                )
              ) : item.acceptedOptionIds?.length ? (
                item.acceptedOptionIds.join(
                  item.answerMatchMode === 'any' ? ' or ' : ', ',
                )
              ) : (
                item.derivedAnswerOptionId
              )}
            </strong>
          </div>
        </>
      )}
      {item.explanation ? (
        <div className={styles.reviewRow}>
          <span className={styles.reviewLabel}>Explanation:</span>
          <span>{item.explanation}</span>
        </div>
      ) : null}
    </div>
  );
}

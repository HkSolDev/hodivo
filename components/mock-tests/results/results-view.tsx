import React from 'react';
import styles from '../mock-tests.module.css';
import Link from 'next/link';
import type {
  ClientMockTestSet,
  MockTestGradeResult,
} from '../../../src/lib/mock-tests';
import type { SectionScoreSummary } from '../../../src/lib/mock-test-rules';
import { MyAttemptsLink } from '../my-attempts-link';
import { ScoreSummary } from './score-summary';
import { sectionAccuracy } from '../../../src/lib/mock-practice';
import { SectionAccuracyList } from './section-accuracy';
import { ReviewCard } from './review-card';

export interface ScoredDisplayFields {
  readonly attemptId?: string | null;
  readonly ruleLabel?: string | null;
  readonly markingScale?: number | null;
  readonly overallMarksScaled?: number | null;
  readonly maxMarksScaled?: number | null;
  readonly markingBreakdown?: string | null;
  readonly sectionScores?: readonly SectionScoreSummary[];
  readonly marksBasis?: 'practice';
}

export type MockTestDisplayResult = MockTestGradeResult & ScoredDisplayFields;

export function MockTestResultsView({
  set,
  result,
  attemptId = null,
  resultHeadingRef,
  missedFirst = true,
  retryError = null,
  starting = false,
  onChangeMissedFirst,
  onRetryMissed,
  onPracticeAgain,
}: {
  set: ClientMockTestSet;
  result: MockTestDisplayResult;
  attemptId?: string | null;
  resultHeadingRef?: React.RefObject<HTMLHeadingElement | null>;
  missedFirst?: boolean;
  retryError?: string | null;
  starting?: boolean;
  onChangeMissedFirst?: (value: boolean) => void;
  onRetryMissed?: () => void;
  onPracticeAgain?: () => void;
}) {
  const questionById = new Map(set.questions.map((q) => [q.id, q]));
  const missedOrSkippedIds = [...result.retryQuestionIds];
  const wrongCount = result.counts.incorrect;
  const orderedReview = missedFirst
    ? [
        ...result.review.filter((item) => item.status !== 'correct'),
        ...result.review.filter((item) => item.status === 'correct'),
      ]
    : result.review;
  const showOrderToggle =
    result.counts.correct > 0 && missedOrSkippedIds.length > 0;

  const againLabel =
    set.kind === 'source-paper' ? 'Practice full set again' : 'Practise again';

  return (
    <section aria-label="Practice results">
      <h1
        ref={resultHeadingRef}
        tabIndex={-1}
        className={styles.attemptHeading}
        style={{ marginBottom: 'var(--space-3)', fontSize: '1.35rem' }}
      >
        Practice results
      </h1>

      <ScoreSummary result={result} />
      <MyAttemptsLink />
      {retryError ? (
        <p className="notice notice-error" role="alert">
          {retryError}
        </p>
      ) : null}
      <SectionAccuracyList
        examKey={set.examKey}
        rows={result.sectionCounts ?? sectionAccuracy(result.review)}
        attemptId={attemptId}
      />

      <div className={styles.reviewControls}>
        {showOrderToggle && onChangeMissedFirst ? (
          <div
            className={styles.reviewOrderToggle}
            role="group"
            aria-label="Review order"
          >
            <button
              type="button"
              className="control-pill"
              aria-pressed={missedFirst}
              onClick={() => onChangeMissedFirst(true)}
            >
              Missed &amp; skipped first
            </button>
            <button
              type="button"
              className="control-pill"
              aria-pressed={!missedFirst}
              onClick={() => onChangeMissedFirst(false)}
            >
              Original order
            </button>
          </div>
        ) : null}
        {wrongCount > 0 && onRetryMissed ? (
          <button
            type="button"
            className="button button-secondary"
            disabled={starting}
            onClick={onRetryMissed}
          >
            {starting
              ? 'Starting…'
              : `Retry ${wrongCount} wrong ${wrongCount === 1 ? 'answer' : 'answers'}`}
          </button>
        ) : null}
      </div>

      <div className={styles.questionStack}>
        {orderedReview.map((item) => (
          <ReviewCard
            key={item.id}
            item={item}
            question={questionById.get(item.id)}
            markingScale={result.markingScale}
            timeSeconds={
              result.questionSeconds &&
              Object.hasOwn(result.questionSeconds, item.id)
                ? result.questionSeconds[item.id]
                : undefined
            }
          />
        ))}
      </div>

      <div className={styles.submitBar}>
        <Link
          href={`/mock-tests/${set.examKey}`}
          className="button button-secondary"
        >
          Back to {set.examName}
        </Link>
        {onPracticeAgain ? (
          <button
            type="button"
            className={`button button-primary ${styles.submitAction}`}
            disabled={starting}
            onClick={onPracticeAgain}
          >
            <span>{starting ? 'Starting…' : againLabel}</span>
            <span aria-hidden="true">↺</span>
          </button>
        ) : null}
      </div>
    </section>
  );
}

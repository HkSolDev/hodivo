import React from 'react';
import styles from '../mock-tests.module.css';
import { PillRow } from '../../ui/pill-row';
import type { MockQuestionReview } from '../../../src/lib/mock-tests';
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

type ReviewFilter = 'all' | MockQuestionReview['status'];

const REVIEW_FILTERS: readonly { value: ReviewFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'correct', label: 'Correct' },
  { value: 'incorrect', label: 'Incorrect' },
  { value: 'skipped', label: 'Skipped' },
];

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
  const [filter, setFilter] = React.useState<ReviewFilter>('all');
  const shownReview =
    filter === 'all'
      ? orderedReview
      : orderedReview.filter((item) => item.status === filter);
  const filters = REVIEW_FILTERS.map(({ value, label }) => {
    const count =
      value === 'all'
        ? result.review.length
        : result.review.filter((item) => item.status === value).length;
    return { value, label: `${label} (${count})`, disabled: count === 0 };
  });
  const showOrderToggle =
    filter === 'all' &&
    result.counts.correct > 0 &&
    missedOrSkippedIds.length > 0;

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
        {result.review.length > 0 ? (
          <PillRow
            label="Show questions"
            className={styles.reviewOrderToggle}
            options={filters}
            value={filter}
            onSelect={setFilter}
          />
        ) : null}
        {showOrderToggle && onChangeMissedFirst ? (
          <PillRow
            label="Review order"
            className={styles.reviewOrderToggle}
            options={[
              { value: 'missed', label: 'Missed & skipped first' },
              { value: 'original', label: 'Original order' },
            ]}
            value={missedFirst ? 'missed' : 'original'}
            onSelect={(value) => onChangeMissedFirst(value === 'missed')}
          />
        ) : null}
        {wrongCount > 0 && onRetryMissed ? (
          <button
            type="button"
            className="button button-primary"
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
        {shownReview.map((item) => (
          <ReviewCard
            key={item.id}
            item={item}
            question={questionById.get(item.id)}
            markingScale={result.markingScale}
            help={
              attemptId
                ? { examKey: set.examKey, setSlug: set.setSlug, attemptId }
                : undefined
            }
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

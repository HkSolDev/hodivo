import React from 'react';
import {
  scorePercent,
  type ExamProgress,
  type HistoryMarks,
  type HistoryScore,
} from '../../src/lib/mock-history';
import { formatMarks } from '../../src/lib/mock-test-display';
import { formatCountdown } from './format-countdown';
import { SectionAccuracyList } from './results/section-accuracy';
import styles from './mock-tests.module.css';

function marks({
  overallMarksScaled,
  maxMarksScaled,
  markingScale,
}: HistoryMarks) {
  return `${formatMarks(overallMarksScaled, markingScale)} / ${formatMarks(maxMarksScaled, markingScale)} marks`;
}

export function AttemptScore({ score }: { score: HistoryScore }) {
  const {
    correct,
    total,
    elapsedSeconds,
    overallMarksScaled,
    maxMarksScaled,
    markingScale,
  } = score;
  const scored =
    overallMarksScaled != null &&
    maxMarksScaled != null &&
    markingScale &&
    markingScale > 0;
  const percent = scored ? scorePercent(score) : null;
  return (
    <span className={styles.attemptScore}>
      <strong>
        {scored
          ? marks({ overallMarksScaled, maxMarksScaled, markingScale })
          : `${correct} of ${total} correct`}
      </strong>
      {percent != null && <span>{percent}%</span>}
      {elapsedSeconds != null && (
        <span className="small muted">
          Elapsed time {formatCountdown(elapsedSeconds * 1000)}
        </span>
      )}
    </span>
  );
}

export function ExamProgressView({ exam }: { exam: ExamProgress }) {
  const { examKey, examName, sections, trends } = exam;
  if (!sections.length && !trends.length) return null;
  return (
    <section aria-label={`${examName} progress`}>
      <h2>{examName}</h2>
      {trends.map(({ ruleVersionId, ruleLabel, maxMarksScaled, scores }) => (
        <div
          key={`${ruleVersionId}:${maxMarksScaled}`}
          className={styles.questionCard}
        >
          <h3 className={styles.attemptHeading}>
            Score trend · Rule {ruleLabel}
          </h3>
          <p className="small muted">Full timed papers, oldest to newest</p>
          {scores.map(marks).join(' → ')}
        </div>
      ))}
      {sections.length > 0 && (
        <>
          <p className="small muted">
            Up to 20 recent finished attempts, excluding retries and mistake
            sessions. Skips count. Each section needs 10 questions.
          </p>
          <SectionAccuracyList
            examKey={examKey}
            rows={sections}
            minimum={10}
            attemptId={null}
          />
        </>
      )}
    </section>
  );
}

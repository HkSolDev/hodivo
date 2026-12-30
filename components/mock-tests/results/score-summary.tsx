import React from 'react';
import styles from '../mock-tests.module.css';
import { formatMarks } from '../../../src/lib/mock-test-display';
import type { MockTestDisplayResult } from './results-view';

export function hasMarks(result: MockTestDisplayResult): boolean {
  return (
    typeof result.overallMarksScaled === 'number' &&
    typeof result.maxMarksScaled === 'number' &&
    typeof result.markingScale === 'number'
  );
}

export function ScoreSummary({ result }: { result: MockTestDisplayResult }) {
  const marked = hasMarks(result);
  return (
    <>
      {marked ? (
        <div
          className={styles.questionCard}
          style={{ marginBottom: 'var(--space-4)' }}
        >
          <div className={styles.questionTop}>
            <span className={styles.summaryLabel}>
              {result.marksBasis === 'practice'
                ? 'Marks for these questions'
                : 'Total marks'}
            </span>
            {result.ruleLabel ? (
              <span className="small muted">Rule {result.ruleLabel}</span>
            ) : null}
          </div>
          <div className={styles.summaryValue}>
            {formatMarks(result.overallMarksScaled!, result.markingScale!)} /{' '}
            {formatMarks(result.maxMarksScaled!, result.markingScale!)} marks
          </div>
          {result.markingBreakdown ? (
            <p className="small muted" style={{ margin: 0 }}>
              {result.markingBreakdown}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className={styles.summaryGrid} role="status">
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Correct</span>
          <span className={styles.summaryValue}>{result.counts.correct}</span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Incorrect</span>
          <span className={styles.summaryValue}>{result.counts.incorrect}</span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Skipped</span>
          <span className={styles.summaryValue}>{result.counts.skipped}</span>
        </div>
      </div>

      {marked && result.sectionScores && result.sectionScores.length > 0 ? (
        <div
          className={styles.questionStack}
          style={{ marginBottom: 'var(--space-4)' }}
          aria-label="Section scores"
        >
          {result.sectionScores.map((sec) => (
            <div key={sec.sectionId} className={styles.topicCard}>
              <div>
                <div className={styles.topicTitle}>{sec.label}</div>
                <div className="small muted">
                  {result.marksBasis === 'practice'
                    ? `${sec.correct} correct · ${sec.incorrect} wrong · ${sec.skipped} skipped`
                    : sec.qualifyingOnly
                      ? 'Qualifying only (excluded from overall score)'
                      : 'Counts toward overall score'}
                  {sec.qualifyingStatus
                    ? ` · ${sec.qualifyingStatus === 'qualified' ? 'Qualified' : 'Not qualified'}`
                    : ''}
                </div>
              </div>
              <strong>
                {formatMarks(sec.marksScaled, result.markingScale!)} /{' '}
                {formatMarks(sec.maxMarksScaled, result.markingScale!)}
              </strong>
            </div>
          ))}
        </div>
      ) : null}

      {!marked ? (
        <p className="notice">
          No verified marking rule fits these questions, so only correct,
          incorrect, and skipped counts are shown.
        </p>
      ) : null}
    </>
  );
}

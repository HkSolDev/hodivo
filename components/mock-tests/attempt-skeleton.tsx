import React from 'react';
import paperStyles from '../papers/papers.module.css';
import skeletonStyles from '../jobs/job-list-skeleton.module.css';
import styles from './mock-tests.module.css';

const bar = (shape: string | undefined) => `${skeletonStyles.bar} ${shape}`;

// The shape of the test screen, so nothing jumps when the questions arrive.
export function AttemptSkeleton({ label }: { label: string }) {
  return (
    <div className={paperStyles.page} role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className={styles.previewBanner} aria-hidden="true">
        <span className={bar(skeletonStyles.button)} />
        <span className={bar(skeletonStyles.pill)} />
      </div>
      <div
        className={`skeleton-card ${skeletonStyles.card} ${styles.skeletonQuestion}`}
        aria-hidden="true"
      >
        <span className={bar(skeletonStyles.title)} />
        <span className={bar(skeletonStyles.body)} />
        <span className={bar(skeletonStyles.body)} />
        {[0, 1, 2, 3].map((option) => (
          <span key={option} className={bar(styles.skeletonOption)} />
        ))}
      </div>
    </div>
  );
}

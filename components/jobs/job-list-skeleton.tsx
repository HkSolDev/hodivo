import React from 'react';
import styles from './job-list-skeleton.module.css';

export function JobListSkeleton({
  count = 3,
  className,
  label = 'Loading jobs…',
  showActions = false,
}: {
  count?: number;
  className?: string;
  label?: string;
  showActions?: boolean;
}) {
  return (
    <div className={className} role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, idx) => (
        <div
          key={idx}
          className={`skeleton-card ${styles.card}`}
          aria-hidden="true"
        >
          <span className={`${styles.bar} ${styles.title}`} />
          <span className={`${styles.bar} ${styles.titleShort}`} />
          <span className={`${styles.bar} ${styles.meta}`} />
          <div className={styles.statusRow}>
            <span className={`${styles.bar} ${styles.pill}`} />
            <span className={`${styles.bar} ${styles.deadline}`} />
          </div>
          <span className={`${styles.bar} ${styles.body}`} />
          {showActions ? (
            <div className={styles.actions}>
              <span className={`${styles.bar} ${styles.button}`} />
              <span className={`${styles.bar} ${styles.button}`} />
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

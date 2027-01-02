import React from 'react';
import Link from 'next/link';
import {
  examUpdatesTabHref,
  type ExamUpdatesTabValue,
} from './exam-updates-data';
import styles from './exam-updates.module.css';

export function ExamUpdatesPaginationNav({
  tabValue,
  q,
  previousPage,
  nextPage,
}: {
  tabValue: ExamUpdatesTabValue;
  q: string;
  previousPage: number | null;
  nextPage: number | null;
}) {
  if (previousPage === null && nextPage === null) return null;
  return (
    <div className={styles.browsePages}>
      <nav aria-label="Exam update pages">
        {previousPage !== null && (
          <Link
            prefetch={false}
            rel="prev"
            href={examUpdatesTabHref({ value: tabValue }, q, previousPage)}
          >
            ← Previous page
          </Link>
        )}
        {nextPage !== null && (
          <Link
            prefetch={false}
            rel="next"
            href={examUpdatesTabHref({ value: tabValue }, q, nextPage)}
          >
            Next page →
          </Link>
        )}
      </nav>
    </div>
  );
}

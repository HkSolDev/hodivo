import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getMockTestCatalogue } from '../../src/lib/mock-tests';
import paperStyles from '../../components/papers/papers.module.css';
import styles from '../../components/mock-tests/mock-tests.module.css';

export const metadata: Metadata = {
  title: 'Mock Tests | Local Practice Preview',
  description:
    'Interactive previous-year question bank and mock practice sets on Hodivo.',
  robots: { index: false, follow: false },
};

export default async function MockTestsCataloguePage() {
  const exams = getMockTestCatalogue();

  return (
    <div className={paperStyles.page}>
      <header className={paperStyles.indexHeader}>
        <h1>Mock tests</h1>
        <p className="muted">
          Choose your exam to practice previous-year sets, sections, or topics ·
          Local V0 preview
        </p>
      </header>

      <div className={styles.setGrid}>
        {exams.map((exam) => (
          <article key={exam.examKey} className={styles.setCard}>
            <div className={styles.setCardHeader}>
              <span className="badge">{exam.groupLabel}</span>
              <span className={paperStyles.badge}>
                Local preview · Derived answers
              </span>
            </div>

            <h2 className={styles.setTitle}>{exam.examName}</h2>

            <div className={styles.setMeta}>
              <span>{exam.stageLabel}</span>
              <span>· {exam.paperTypeLabel}</span>
              <span>· Cycle {exam.latestCycleYear}</span>
              <span>
                · {exam.questionCount}{' '}
                {exam.questionCount === 1 ? 'question' : 'questions'}
              </span>
            </div>

            <div className={styles.setActions}>
              <Link
                href={`/mock-tests/${exam.examKey}`}
                className={`button button-primary ${styles.startButton}`}
              >
                <span>Open {exam.examName}</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

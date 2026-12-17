import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { deferCataloguePrerenderOnBuild } from '../../lib/build-prerender-fallback';
import { fetchMockTestCatalogue } from '../../components/mock-tests/mock-test-data';
import paperStyles from '../../components/papers/papers.module.css';
import styles from '../../components/mock-tests/mock-tests.module.css';

export const revalidate = 21600;

export const metadata: Metadata = {
  title: 'Mock Tests | Untimed Practice',
  description:
    'Interactive previous-year question bank and untimed topic practice on Hodivo.',
  robots: { index: false, follow: false },
};

export default async function MockTestsCataloguePage() {
  const { exams, unavailable } = await fetchMockTestCatalogue();
  if (unavailable) {
    await deferCataloguePrerenderOnBuild(
      'Mock tests are temporarily unavailable',
    );
  }

  return (
    <div className={paperStyles.page}>
      <header className={paperStyles.indexHeader}>
        <h1>Mock tests</h1>
        <p className="muted">
          Choose your exam to practice timed previous-year papers or untimed
          sections and topics
        </p>
      </header>

      <div className={styles.setGrid}>
        {exams.map((exam) => (
          <article key={exam.examKey} className={styles.setCard}>
            <div className={styles.setCardHeader}>
              <span className="badge">{exam.groupLabel}</span>
              <span className={paperStyles.badge}>
                {exam.isTimed
                  ? 'Timed papers · Official keys'
                  : 'Untimed practice · Derived answers'}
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

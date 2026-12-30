import React from 'react';
import Link from 'next/link';
import type { MockTestExamPageData } from '../../src/lib/mock-tests';
import {
  formatMockTestCardTitle,
  formatStagePaperLabel,
} from '../../src/lib/mock-test-display';
import paperStyles from '../papers/papers.module.css';
import styles from './mock-tests.module.css';

export function PaperCards({
  papers,
  exam,
}: {
  papers: MockTestExamPageData['sourcePapers'];
  exam: MockTestExamPageData['exam'];
}) {
  return (
    <div className={styles.setGrid}>
      {papers.map((paper) => {
        const setHref = `/mock-tests/${exam.examKey}/${paper.setSlug}`;
        const badgeLabel = formatStagePaperLabel(
          paper.stageLabel,
          paper.paperTypeLabel,
        );
        const cardTitle = formatMockTestCardTitle({
          ...paper,
          examName: exam.examName,
        });
        return (
          <article key={paper.id} className={styles.setCard}>
            <div className={styles.setCardHeader}>
              {badgeLabel ? <span className="badge">{badgeLabel}</span> : null}
              <span className={paperStyles.badge}>
                {paper.isTimed
                  ? `Timed · ${Math.round((paper.durationSeconds ?? 8100) / 60)} min · ${paper.markingLabel ?? '+3/−1'}`
                  : 'Untimed practice'}
              </span>
            </div>

            <h3 className={styles.setTitle}>
              <Link href={setHref} className={styles.setTitleLink}>
                {cardTitle}
              </Link>
            </h3>

            <div className={styles.setMeta}>
              <span>
                {paper.questionCount}{' '}
                {paper.questionCount === 1 ? 'question' : 'questions'}
              </span>
              <span>· Cycle {paper.examCycleYear}</span>
            </div>

            <div className={styles.setActions}>
              <Link
                href={setHref}
                className={`button button-secondary ${styles.startButton}`}
              >
                <span>
                  {paper.isTimed ? 'View timed paper' : 'View practice set'}
                </span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </article>
        );
      })}
    </div>
  );
}

import React from 'react';
import Link from 'next/link';
import {
  answerKeyStatusLabel,
  type PublicPaperSummaryItem,
} from './papers-data';
import styles from './papers.module.css';

export function JobPapersCard({
  papers,
  examKey,
}: {
  papers: PublicPaperSummaryItem[];
  examKey?: string | null;
}) {
  if (!papers.length) return null;

  return (
    <div>
      <ul className={styles.paperList}>
        {papers.slice(0, 6).map((paper) => (
          <li key={paper.id} className={styles.card}>
            <Link
              href={`/papers/${paper.examKey}/${paper.slug}`}
              className={styles.cardLink}
            >
              <strong>{paper.title}</strong>
              <div className={styles.metaRow}>
                <span>{paper.year}</span>
                {paper.stageOrPaper ? (
                  <span>· {paper.stageOrPaper}</span>
                ) : null}
                <span className={styles.badge}>
                  {answerKeyStatusLabel(paper.answerKeyStatus)}
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {examKey ? (
        <p className="small" style={{ marginTop: 'var(--space-3)' }}>
          <Link href={`/papers/${examKey}`}>
            Browse all {papers[0]?.examName ?? examKey} previous year papers →
          </Link>
        </p>
      ) : null}
    </div>
  );
}

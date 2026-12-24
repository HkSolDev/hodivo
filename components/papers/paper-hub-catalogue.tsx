'use client';

import React, { useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  answerKeyStatusLabel,
  type PublicPaperSummaryItem,
} from './papers-data';
import { PAPERS_AD_SLOT } from '../ads/adsense';
import { DisplayAdPlacement } from '../jobs/ad-placement-preview';
import { filterPapers, paperLabel, paperOrder } from './paper-hub-order';
import styles from './papers.module.css';

export function PaperHubCatalogue({
  papers,
  recommendation,
}: {
  papers: PublicPaperSummaryItem[];
  recommendation?: ReactNode;
}) {
  const [year, setYear] = useState('');
  const [paper, setPaper] = useState('');
  const years = [...new Set(papers.map((item) => item.year))].sort(
    (a, b) => b - a,
  );
  const labels = [...new Set(papers.map(paperLabel).filter(Boolean))].sort(
    paperOrder.compare,
  );
  const visiblePapers = filterPapers(papers, year, paper);
  const filtered = Boolean(year || paper);

  return (
    <>
      {years.length > 1 || labels.length > 1 || filtered ? (
        <div className={styles.paperFilters}>
          {years.length > 1 ? (
            <label>
              Year
              <select
                value={year}
                onChange={(event) => setYear(event.target.value)}
              >
                <option value="">All years</option>
                {years.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          ) : null}
          {labels.length > 1 ? (
            <label>
              Paper / Shift
              <select
                value={paper}
                onChange={(event) => setPaper(event.target.value)}
              >
                <option value="">All papers</option>
                {labels.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          ) : null}
          {filtered ? (
            <button
              type="button"
              className="control-pill"
              onClick={() => {
                setYear('');
                setPaper('');
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : null}
      <p role="status" className={filtered ? 'muted' : 'sr-only'}>
        {visiblePapers.length === 0
          ? 'No papers match these filters.'
          : `${visiblePapers.length} ${visiblePapers.length === 1 ? 'paper' : 'papers'}`}
      </p>
      <ul className={styles.paperList}>
        {visiblePapers.map((paper, index) => (
          <React.Fragment key={paper.id}>
            <li>
              <Link
                href={`/papers/${paper.examKey}/${paper.slug}`}
                className={`${styles.card} ${styles.cardLink}`}
              >
                <strong>{paper.title}</strong>
                <div className={styles.metaRow}>
                  <span>{paper.year}</span>
                  {paper.stageOrPaper ? (
                    <span>· {paper.stageOrPaper}</span>
                  ) : null}
                  {paper.language ? <span>· {paper.language}</span> : null}
                  <span className={styles.badge}>
                    {answerKeyStatusLabel(paper.answerKeyStatus)}
                  </span>
                </div>
              </Link>
            </li>
            {index === 1 && visiblePapers.length > 2 && recommendation ? (
              <li>{recommendation}</li>
            ) : null}
            {!filtered && (index === 5 || index === 10) ? (
              <DisplayAdPlacement
                placement="paper-hub-feed"
                slotId={PAPERS_AD_SLOT}
                houseAd={index === 10}
              />
            ) : null}
          </React.Fragment>
        ))}
      </ul>
      {!filtered && visiblePapers.length >= 6 && visiblePapers.length <= 10 ? (
        <div className={styles.adBuffer}>
          <DisplayAdPlacement placement="paper-hub-promo" houseAd />
        </div>
      ) : null}
    </>
  );
}

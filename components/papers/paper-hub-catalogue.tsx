'use client';

import React, { useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  answerKeyStatusLabel,
  type PublicPaperSummaryItem,
} from './papers-data';
import { SearchField } from '../ui/search-field';
import { ExamUpdatesAdPreview } from '../jobs/ad-placement-preview';
import { matchesPaperSearch } from './paper-hub-search';
import styles from './papers.module.css';

const paperOrder = new Intl.Collator('en-IN', {
  numeric: true,
  sensitivity: 'base',
});

function paperLabel(paper: PublicPaperSummaryItem) {
  return paper.stageOrPaper?.trim() ?? '';
}

export function filterPapers(
  papers: PublicPaperSummaryItem[],
  year: string,
  paper: string,
  query = '',
) {
  return papers
    .filter(
      (item) =>
        (!year || String(item.year) === year) &&
        (!paper || paperLabel(item) === paper) &&
        matchesPaperSearch(
          `${item.title} ${item.year} ${paperLabel(item)} ${item.language ?? ''}`,
          query,
        ),
    )
    .sort(
      (a, b) =>
        b.year - a.year ||
        paperOrder.compare(paperLabel(a), paperLabel(b)) ||
        paperOrder.compare(a.title, b.title) ||
        paperOrder.compare(a.slug, b.slug),
    );
}

export function PaperHubCatalogue({
  papers,
  recommendation,
}: {
  papers: PublicPaperSummaryItem[];
  recommendation?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [year, setYear] = useState('');
  const [paper, setPaper] = useState('');
  const years = [...new Set(papers.map((item) => item.year))].sort(
    (a, b) => b - a,
  );
  const labels = [...new Set(papers.map(paperLabel).filter(Boolean))].sort(
    paperOrder.compare,
  );
  const visiblePapers = filterPapers(papers, year, paper, query);
  const filtered = Boolean(year || paper || query.trim());

  return (
    <>
      <div
        className={styles.catalogueSearch}
        role="search"
        aria-label="Papers in this exam"
      >
        <SearchField
          aria-label="Search papers in this exam"
          placeholder="Search papers, years or shifts"
          value={query}
          maxLength={100}
          onChange={(event) => setQuery(event.target.value)}
          onClear={query ? () => setQuery('') : undefined}
        />
      </div>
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
                setQuery('');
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
            {process.env.NODE_ENV !== 'production' &&
            !filtered &&
            visiblePapers.length >= 6 &&
            index === 5 ? (
              <ExamUpdatesAdPreview variant="feed" />
            ) : null}
          </React.Fragment>
        ))}
      </ul>
    </>
  );
}

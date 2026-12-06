'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { SearchField } from '../ui/search-field';
import type { PaperHubSummaryItem } from './papers-data';
import { matchesPaperHub } from './paper-hub-search';
import styles from './papers.module.css';

export function PaperCatalogue({ hubs }: { hubs: PaperHubSummaryItem[] }) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const matches = hubs.filter((hub) => matchesPaperHub(hub, query));

  return (
    <>
      <div
        className={styles.catalogueSearch}
        role="search"
        aria-label="Paper catalogue"
      >
        <SearchField
          ref={input}
          aria-label="Search exams or subjects"
          placeholder="Search exams or subjects"
          value={query}
          maxLength={100}
          onChange={(event) => setQuery(event.target.value)}
          onClear={
            query
              ? () => {
                  setQuery('');
                  input.current?.focus();
                }
              : undefined
          }
        />
      </div>
      <p role="status" className={matches.length ? 'sr-only' : 'muted'}>
        {matches.length === 0
          ? 'No exams match your search.'
          : query.trim() &&
            `${matches.length} matching ${matches.length === 1 ? 'exam' : 'exams'}`}
      </p>
      <div className={styles.hubGrid}>
        {matches.map((hub) => (
          <Link
            key={hub.examKey}
            href={`/papers/${hub.examKey}`}
            className={`${styles.card} ${styles.cardLink}`}
          >
            <strong>{hub.examName}</strong>
            <div className={styles.metaRow}>
              <span>
                {hub.paperCount} {hub.paperCount === 1 ? 'paper' : 'papers'}
              </span>
              <span>· Latest {hub.latestYear}</span>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}

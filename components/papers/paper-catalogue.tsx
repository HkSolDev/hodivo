'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { SearchField } from '../ui/search-field';
import { PAPERS_AD_SLOT } from '../ads/adsense';
import { DisplayAdPlacement } from '../jobs/ad-placement-preview';
import type { PaperHubSummaryItem } from './papers-data';
import { searchPaperHubs, type PaperHubSort } from './paper-hub-search';
import styles from './papers.module.css';

export function groupPaperHubsByLetter(hubs: PaperHubSummaryItem[]) {
  const groups: Array<{ letter: string; hubs: PaperHubSummaryItem[] }> = [];
  for (const hub of hubs) {
    const first = hub.examName.trim().charAt(0).toUpperCase();
    const letter = /[A-Z]/.test(first) ? first : '#';
    const last = groups[groups.length - 1];
    if (last && last.letter === letter) {
      last.hubs.push(hub);
    } else {
      groups.push({ letter, hubs: [hub] });
    }
  }
  return groups;
}

function HubCard({ hub }: { hub: PaperHubSummaryItem }) {
  return (
    <Link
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
  );
}

export function PaperCatalogue({ hubs }: { hubs: PaperHubSummaryItem[] }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<PaperHubSort>('az');
  const input = useRef<HTMLInputElement>(null);
  const matches = searchPaperHubs(hubs, query, sort);
  const isUnfiltered = !query.trim();
  const groups = sort === 'az' ? groupPaperHubsByLetter(matches) : [];
  const promoAfterGroupIndex = isUnfiltered
    ? groups.length >= 4
      ? 1
      : groups.length >= 2 && matches.length >= 6
        ? 0
        : -1
    : -1;

  return (
    <>
      <div className={styles.catalogueControls}>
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
        <div className={styles.sortSwitch} role="group" aria-label="Sort exams">
          <button
            type="button"
            aria-pressed={sort === 'default'}
            onClick={() => setSort('default')}
          >
            Latest
          </button>
          <button
            type="button"
            aria-pressed={sort === 'az'}
            onClick={() => setSort('az')}
          >
            A–Z
          </button>
        </div>
      </div>
      <p role="status" className={matches.length ? 'sr-only' : 'muted'}>
        {matches.length === 0
          ? 'No exams match your search.'
          : query.trim() &&
            `${matches.length} matching ${matches.length === 1 ? 'exam' : 'exams'}`}
      </p>
      {sort === 'az' ? (
        <div className={styles.letterGroups}>
          {groups.map((group, groupIndex) => (
            <React.Fragment key={group.letter}>
              <section
                className={styles.letterSection}
                aria-labelledby={`papers-letter-${group.letter}`}
              >
                <h2
                  id={`papers-letter-${group.letter}`}
                  className={styles.letterHeading}
                >
                  {group.letter}
                </h2>
                <div className={styles.hubGrid}>
                  {group.hubs.map((hub) => (
                    <HubCard key={hub.examKey} hub={hub} />
                  ))}
                </div>
              </section>
              {groupIndex === promoAfterGroupIndex ? (
                <div className={styles.adBuffer}>
                  <DisplayAdPlacement
                    placement="paper-catalogue-promo"
                    houseAd
                  />
                </div>
              ) : null}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <div className={styles.hubGrid}>
          {matches.map((hub, index) => (
            <React.Fragment key={hub.examKey}>
              <HubCard hub={hub} />
              {isUnfiltered && matches.length >= 8 && index === 5 ? (
                <div
                  className={styles.adBuffer}
                  style={{ gridColumn: '1 / -1' }}
                >
                  <DisplayAdPlacement
                    placement="paper-catalogue-promo"
                    houseAd
                  />
                </div>
              ) : null}
            </React.Fragment>
          ))}
        </div>
      )}
      {isUnfiltered && matches.length > 0 ? (
        <DisplayAdPlacement
          placement="paper-catalogue"
          slotId={PAPERS_AD_SLOT}
        />
      ) : null}
    </>
  );
}

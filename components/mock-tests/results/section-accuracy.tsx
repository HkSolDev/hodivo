'use client';

import React, { useId } from 'react';
import Link, { useLinkStatus } from 'next/link';
import type { SectionAccuracy } from '../../../src/lib/mock-practice';
import styles from '../mock-tests.module.css';

function PractiseLabel() {
  return useLinkStatus().pending ? 'Opening…' : 'Practise this';
}

function SectionRow({
  row,
  href,
  minimum,
}: {
  row: SectionAccuracy;
  href: string | null;
  minimum: number;
}) {
  const titleId = useId();
  return (
    <li className={styles.topicCard}>
      <div id={titleId}>
        <div className={styles.topicTitle}>{row.label}</div>
        <div className="small muted">
          {row.total < minimum
            ? `Not enough questions yet (${row.total} of ${minimum})`
            : `${row.correct} of ${row.total} correct`}
        </div>
      </div>
      {href ? (
        <Link
          href={href}
          className="button button-secondary button-auto"
          aria-describedby={titleId}
          aria-label={`Practise this ${row.label}`}
        >
          <PractiseLabel />
        </Link>
      ) : null}
    </li>
  );
}

export function SectionAccuracyList({
  examKey,
  rows,
  minimum = 0,
  attemptId,
}: {
  examKey: string;
  rows: readonly SectionAccuracy[];
  minimum?: number;
  attemptId: string | null;
}) {
  const headingId = useId();
  if (!rows.length) return null;
  // The query gives the section just practised a new page key.
  const query = attemptId ? `?from=${encodeURIComponent(attemptId)}` : '';
  return (
    <section
      aria-labelledby={headingId}
      style={{ marginBottom: 'var(--space-4)' }}
    >
      <h2 id={headingId} className={styles.attemptHeading}>
        Accuracy by section
      </h2>
      <ul
        className={styles.questionStack}
        style={{ listStyle: 'none', padding: 0, margin: 'var(--space-2) 0 0' }}
      >
        {[...rows]
          .sort((a, b) => Number(a.total < minimum) - Number(b.total < minimum))
          .map((row) => (
            <SectionRow
              key={row.sectionId ?? row.label}
              row={row}
              minimum={minimum}
              href={
                row.sectionId
                  ? `/mock-tests/${encodeURIComponent(examKey)}/section-${row.sectionId}${query}`
                  : null
              }
            />
          ))}
      </ul>
    </section>
  );
}

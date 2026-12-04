import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import {
  fetchPaperHubs,
  paperBreadcrumbJsonLd,
  papersIndexMetadata,
} from '../../components/papers/papers-data';
import styles from '../../components/papers/papers.module.css';

export function generateMetadata(): Metadata {
  return papersIndexMetadata();
}

export default async function PapersIndexPage() {
  const { hubs, unavailable } = await fetchPaperHubs();
  const breadcrumb = paperBreadcrumbJsonLd([
    { name: 'Home', path: '/' },
    { name: 'Previous year papers', path: '/papers' },
  ]);

  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }}
      />
      <nav
        className={`small muted ${styles.breadcrumb}`}
        aria-label="Breadcrumb"
      >
        <Link href="/">Home</Link>
        {' › '}
        <span aria-current="page">Previous year papers</span>
      </nav>

      <header className={styles.header}>
        <h1>Previous year question papers &amp; official answer keys</h1>
        <p className="muted">
          Verified official PDFs optimized for fast mobile and desktop preview.
        </p>
      </header>

      {unavailable ? (
        <p className="muted">
          Previous year papers are temporarily unavailable. Please try again in
          a moment.
        </p>
      ) : hubs.length === 0 ? (
        <p className="muted">
          No previous year papers have been published yet. Check back soon.
        </p>
      ) : (
        <div className={styles.hubGrid}>
          {hubs.map((hub) => (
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
      )}
    </div>
  );
}

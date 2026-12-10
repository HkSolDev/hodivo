import React from 'react';
import { CommunityPrompt } from '../../components/community/community-prompt';
import { PaperCatalogue } from '../../components/papers/paper-catalogue';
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
      <header className={styles.indexHeader}>
        <h1>Previous year papers</h1>
        <p className="muted">Official PDFs and answer keys</p>
      </header>

      <CommunityPrompt placement="papers-hub" />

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
        <PaperCatalogue hubs={hubs} />
      )}
    </div>
  );
}

import React from 'react';
import { CommunityPrompt } from '../../components/community/community-prompt';
import { PaperCatalogue } from '../../components/papers/paper-catalogue';
import type { Metadata } from 'next';
import { deferCataloguePrerenderOnBuild } from '../../lib/build-prerender-fallback';
import {
  fetchPaperHubs,
  paperBreadcrumbJsonLd,
  papersIndexMetadata,
} from '../../components/papers/papers-data';
import styles from '../../components/papers/papers.module.css';
import { jsonLdHtml } from '@/lib/json-ld';

export const revalidate = 28800;

export function generateMetadata(): Metadata {
  return papersIndexMetadata();
}

export default async function PapersIndexPage() {
  const { hubs, unavailable } = await fetchPaperHubs();
  if (unavailable) {
    await deferCataloguePrerenderOnBuild(
      'Previous year papers are temporarily unavailable',
    );
  }
  const breadcrumb = paperBreadcrumbJsonLd([
    { name: 'Home', path: '/' },
    { name: 'Previous year papers', path: '/papers' },
  ]);

  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdHtml(breadcrumb) }}
      />
      <header className={styles.indexHeader}>
        <h1>Previous year papers</h1>
        <p className="muted">
          Wondering what the exam will really ask? See what it asked before,
          with official PDFs and answer keys.
        </p>
      </header>

      <CommunityPrompt placement="papers-hub" />

      {hubs.length === 0 ? (
        <p className="muted">
          No previous year papers have been published yet. Check back soon.
        </p>
      ) : (
        <PaperCatalogue hubs={hubs} />
      )}
    </div>
  );
}

import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  answerKeyStatusLabel,
  fetchPaperHub,
  isValidPaperSlugSegment,
  paperBreadcrumbJsonLd,
  paperHubMetadata,
} from '../../../components/papers/papers-data';
import { JobCard } from '../../../components/jobs/job-card';
import { CommunityPrompt } from '../../../components/community/community-prompt';
import { AffiliateRecommendationCard } from '../../../components/recommendations/affiliate-recommendation-card';
import { resolveAffiliateRecommendation } from '../../../src/lib/affiliate-recommendations';
import styles from '../../../components/papers/papers.module.css';

export async function generateMetadata(props: {
  params: Promise<{ examKey: string }>;
}): Promise<Metadata> {
  const { examKey } = await props.params;
  if (!isValidPaperSlugSegment(examKey)) {
    return {
      title: 'Not Found | Hodivo',
      robots: { index: false, follow: false },
    };
  }
  const hub = await fetchPaperHub(examKey);
  return paperHubMetadata(examKey, hub ?? null);
}

export default async function PaperExamHubPage(props: {
  params: Promise<{ examKey: string }>;
}) {
  const { examKey } = await props.params;
  if (!isValidPaperSlugSegment(examKey)) {
    notFound();
  }

  const hub = await fetchPaperHub(examKey);
  if (hub === null) notFound();
  const displayName =
    hub?.examName ||
    examKey
      .split('-')
      .map((part) => part.toUpperCase())
      .join(' ');
  const papers = hub?.papers ?? [];
  const jobs = hub?.jobs ?? [];
  const recommendation = resolveAffiliateRecommendation({
    examKey,
    examName: displayName,
  });

  const breadcrumb = paperBreadcrumbJsonLd([
    { name: 'Home', path: '/' },
    { name: 'Previous year papers', path: '/papers' },
    { name: displayName, path: `/papers/${examKey}` },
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
        <Link href="/papers">Previous year papers</Link>
        {' › '}
        <span aria-current="page">{displayName}</span>
      </nav>

      <header className={styles.header}>
        <h1>{displayName} previous year papers</h1>
        <p className="muted">
          {papers.length > 0
            ? `${papers.length} verified ${papers.length === 1 ? 'paper' : 'papers'} with official question paper and answer key previews.`
            : hub === undefined
              ? 'Previous year papers are temporarily unavailable. Please try again in a moment.'
              : `No verified papers have been added for ${displayName} yet.`}
        </p>
      </header>

      {examKey === 'gate-civil-ce' && papers.length > 0 ? (
        <p className="small muted">
          Preparing for PSU recruitment through GATE?{' '}
          <Link href="/jobs/nhpc-trainee-engineer-recruitment-2026-via-gate-2025-2026-mof13phx">
            NHPC Trainee Engineer (Civil) recruitment through GATE
          </Link>
          .
        </p>
      ) : null}

      {papers.length > 0 ? (
        <ul className={styles.paperList}>
          {papers.map((paper, index) => (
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
              {index === 1 && papers.length > 2 && recommendation ? (
                <li>
                  <AffiliateRecommendationCard
                    recommendation={recommendation}
                    pagePath={`/papers/${examKey}`}
                    pageType="paper"
                  />
                </li>
              ) : null}
            </React.Fragment>
          ))}
        </ul>
      ) : (
        <div className={styles.card}>
          <p className="muted">
            We only publish verified official question papers and answer keys.{' '}
            <Link href="/papers">Browse all available exams</Link>.
          </p>
        </div>
      )}

      <CommunityPrompt placement="papers-exam" />

      {papers.length <= 2 && recommendation ? (
        <AffiliateRecommendationCard
          recommendation={recommendation}
          pagePath={`/papers/${examKey}`}
          pageType="paper"
        />
      ) : null}

      {jobs.length > 0 ? (
        <section className={styles.section}>
          <h2>Related {displayName} notifications</h2>
          <div className={styles.hubGrid}>
            {jobs.map((job) => (
              <JobCard key={job.id} job={job} compact />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

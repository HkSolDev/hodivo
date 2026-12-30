import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { deferCataloguePrerenderOnBuild } from '../../lib/build-prerender-fallback';
import { DisplayAdPlacement } from '../../components/jobs/ad-placement-preview';
import { fetchMockTestCatalogue } from '../../components/mock-tests/mock-test-data';
import { MyAttemptsLink } from '../../components/mock-tests/my-attempts-link';
import { formatStagePaperLabel } from '../../src/lib/mock-test-display';
import paperStyles from '../../components/papers/papers.module.css';
import styles from '../../components/mock-tests/mock-tests.module.css';
import { jsonLdHtml } from '@/lib/json-ld';

export const revalidate = 21600;

export const metadata: Metadata = {
  title: 'Free Mock Tests & Previous Year Question Practice',
  description:
    'Practice timed previous-year exam papers, sectional mock tests, and topic-wise question banks for SSC CGL, UPSC EPFO, GATE, and Indian government exams on Hodivo.',
  alternates: {
    canonical: 'https://hodivo.app/mock-tests',
  },
  openGraph: {
    title: 'Free Mock Tests & Previous Year Question Practice | Hodivo',
    description:
      'Practice timed previous-year exam papers, sectional mock tests, and topic-wise question banks for Indian government exams.',
    url: 'https://hodivo.app/mock-tests',
    type: 'website',
  },
};

// Station Master has no exam of its own: it is recruited through NTPC Graduate,
// so its card opens those papers under the name people search for.
const stationMasterCard = <T extends { examKey: string; examName: string }>(
  exam: T,
): T[] =>
  exam.examKey === 'rrb-ntpc-graduate'
    ? [exam, { ...exam, examName: 'RRB Station Master' }]
    : [exam];

export default async function MockTestsCataloguePage() {
  const { exams, unavailable } = await fetchMockTestCatalogue();
  if (unavailable) {
    await deferCataloguePrerenderOnBuild(
      'Mock tests are temporarily unavailable',
    );
  }

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Free Mock Tests & Previous Year Question Practice',
    url: 'https://hodivo.app/mock-tests',
    description:
      'Timed previous-year exam papers and topic-wise practice sets for Indian government exams.',
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: exams.length,
      itemListElement: exams.map((exam, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: exam.examName,
        url: `https://hodivo.app/mock-tests/${exam.examKey}`,
      })),
    },
  };

  return (
    <div className={paperStyles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }}
      />
      <header className={paperStyles.indexHeader}>
        <h1>Mock tests</h1>
        <p className="muted">
          Choose your exam to practice timed previous-year papers or untimed
          sections and topics
        </p>
        <MyAttemptsLink />
      </header>

      <div className={styles.setGrid}>
        {exams.flatMap(stationMasterCard).map((exam) => (
          <article key={exam.examName} className={styles.setCard}>
            <div className={styles.setCardHeader}>
              <span className="badge">{exam.groupLabel}</span>
              <span className={paperStyles.badge}>
                {exam.isTimed ? 'Timed papers' : 'Untimed practice'}
              </span>
            </div>

            <h2 className={styles.setTitle}>{exam.examName}</h2>

            <div className={styles.setMeta}>
              <span>
                {formatStagePaperLabel(exam.stageLabel, exam.paperTypeLabel)}
              </span>
              <span>· Cycle {exam.latestCycleYear}</span>
              <span>
                · {exam.questionCount}{' '}
                {exam.questionCount === 1 ? 'question' : 'questions'}
              </span>
            </div>

            <div className={styles.setActions}>
              <Link
                href={`/mock-tests/${exam.examKey}`}
                className={`button button-secondary ${styles.startButton}`}
              >
                <span>Open {exam.examName}</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </article>
        ))}
      </div>
      <DisplayAdPlacement placement="mock-test-feed" slotId="3781520101" />
      {exams.length >= 2 ? (
        <div className={paperStyles.adBuffer}>
          <DisplayAdPlacement placement="mock-test-promo" houseAd />
        </div>
      ) : null}
    </div>
  );
}

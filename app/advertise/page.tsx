import React from 'react';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import paperStyles from '@/components/papers/papers.module.css';
import feedStyles from '@/components/exam-updates/exam-updates.module.css';
import placementStyles from '@/components/jobs/home-overview.module.css';
import styles from './advertise.module.css';

export const metadata = publicPageMetadata({
  title: 'Advertise on Hodivo',
  description:
    'Preview ads in exam results, on job detail pages, and below the Papers catalogue.',
  pathname: '/advertise',
  robots: { index: false, follow: true },
});

function ExampleResult({ title, stage }: { title: string; stage: string }) {
  return (
    <li className={feedStyles.card}>
      <div className={styles.result}>
        <h3 className={placementStyles.title}>{title}</h3>
        <span className={placementStyles.meta}>{stage}</span>
      </div>
    </li>
  );
}

function SampleCreative({
  placement = 'results',
}: {
  placement?: 'results' | 'sidebar' | 'papers';
}) {
  return (
    <>
      <p className={placementStyles.feedAdLabel}>Sample advertisement</p>
      <picture>
        {placement === 'sidebar' && (
          <source
            media="(min-width: 1050px)"
            srcSet="/study-planner-sidebar.webp"
          />
        )}
        {placement === 'papers' && (
          <source
            media="(min-width: 760px)"
            srcSet="/study-planner-papers.webp"
          />
        )}
        <img
          className={styles.creative}
          src="/study-planner-sample.webp"
          alt="Study Planner. Plan your next week of exam prep."
          width={1536}
          height={512}
        />
      </picture>
    </>
  );
}

export default function AdvertisePage() {
  return (
    <div className={styles.page}>
      <header>
        <h1>Advertise on Hodivo</h1>
        <p>See how your ad could appear across Hodivo.</p>
      </header>

      <div className={styles.placements}>
        <section aria-labelledby="placement-heading">
          <h2 id="placement-heading">Between exam results</h2>
          <p>Sample ad shown among fictional results.</p>
          <ul className={`${feedStyles.list} ${styles.preview}`}>
            <ExampleResult
              title="Records Assistant Written Exam Result"
              stage="Written exam"
            />
            <ExampleResult
              title="Office Assistant Preliminary Result"
              stage="Prelims"
            />
            <li
              className={`${placementStyles.feedAdFrame} ${feedStyles.card}`}
              aria-label="Sample advertisement"
            >
              <SampleCreative />
            </li>
            <ExampleResult
              title="Library Clerk Final Result"
              stage="Final result"
            />
            <ExampleResult
              title="Junior Clerk Written Exam Result"
              stage="Written exam"
            />
          </ul>
        </section>
        <section aria-labelledby="job-preview-heading">
          <h2 id="job-preview-heading">On a job detail page</h2>
          <p>
            Beside job details on wide screens and below how to apply on smaller
            screens.
          </p>
          <div className={styles.jobPreview}>
            <div className={paperStyles.card}>
              <h3>Records Assistant</h3>
              <p>Example Records Office</p>
              <strong>How to apply</strong>
              <p>Read the notice and apply on the official website.</p>
            </div>
            <aside
              className={`${placementStyles.feedAdFrame} ${styles.jobAd}`}
              aria-label="Sample advertisement"
            >
              <SampleCreative placement="sidebar" />
            </aside>
          </div>
        </section>
        <section
          className={styles.wide}
          aria-labelledby="papers-preview-heading"
        >
          <h2 id="papers-preview-heading">Before the footer on Papers</h2>
          <p>A wide placement below the paper catalogue.</p>
          <ul className={styles.paperExamples}>
            <li className={paperStyles.card}>Clerk exam papers</li>
            <li className={paperStyles.card}>Assistant exam papers</li>
            <li className={paperStyles.card}>Graduate exam papers</li>
          </ul>
          <aside
            className={placementStyles.homeBottomAdFrame}
            aria-label="Sample advertisement"
          >
            <SampleCreative placement="papers" />
          </aside>
        </section>
      </div>
    </div>
  );
}

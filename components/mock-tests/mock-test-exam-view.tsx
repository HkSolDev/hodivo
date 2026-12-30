import React from 'react';
import Link from 'next/link';
import type { MockTestExamPageData } from '../../src/lib/mock-tests';
import {
  formatMockTestCardTitle,
  formatStagePaperLabel,
} from '../../src/lib/mock-test-display';
import { DisplayAdPlacement } from '../jobs/ad-placement-preview';
import { MyAttemptsLink } from './my-attempts-link';
import paperStyles from '../papers/papers.module.css';
import styles from './mock-tests.module.css';

export function MockTestExamView({ data }: { data: MockTestExamPageData }) {
  const firstTimedPaper = data.sourcePapers.find((paper) => paper.isTimed);
  const hasTimedPapers = Boolean(firstTimedPaper);
  const timedMarkingLabel = firstTimedPaper?.markingLabel ?? '+3/−1';
  return (
    <div className={paperStyles.page}>
      <nav
        className={`small muted ${paperStyles.breadcrumb} ${styles.inlineLinks}`}
        aria-label="Breadcrumb"
      >
        <Link href="/mock-tests">Mock tests</Link>
        {' › '}
        <span>{data.exam.groupLabel}</span>
        {' › '}
        <span aria-current="page">{data.exam.examName}</span>
      </nav>

      <header className={`${paperStyles.header} ${styles.inlineLinks}`}>
        <h1>{data.exam.examName} practice sets</h1>
        <p className="muted">
          {data.exam.examFullName} · {data.totalQuestions}{' '}
          {data.totalQuestions === 1 ? 'question' : 'questions'}.{' '}
          {hasTimedPapers
            ? `Full timed papers follow the exam clock (${timedMarkingLabel}). `
            : 'Take your time with full papers. '}
          For one section or topic, you choose the timer.
        </p>
        <p>
          <Link href={`/mock-tests/${data.exam.examKey}/mistakes`}>
            Retry my mistakes
          </Link>
        </p>
        <MyAttemptsLink />
      </header>

      <section aria-labelledby="previous-year-sets-heading">
        <h2 id="previous-year-sets-heading" className={styles.sectionHeading}>
          Previous-year practice sets
        </h2>
        <div className={styles.setGrid}>
          {data.sourcePapers.map((paper) => {
            const setHref = `/mock-tests/${data.exam.examKey}/${paper.setSlug}`;
            const badgeLabel = formatStagePaperLabel(
              paper.stageLabel,
              paper.paperTypeLabel,
            );
            const cardTitle = formatMockTestCardTitle({
              ...paper,
              examName: data.exam.examName,
            });
            return (
              <article key={paper.id} className={styles.setCard}>
                <div className={styles.setCardHeader}>
                  {badgeLabel ? (
                    <span className="badge">{badgeLabel}</span>
                  ) : null}
                  <span className={paperStyles.badge}>
                    {paper.isTimed
                      ? `Timed · ${Math.round((paper.durationSeconds ?? 8100) / 60)} min · ${paper.markingLabel ?? '+3/−1'}`
                      : 'Untimed practice'}
                  </span>
                </div>

                <h3 className={styles.setTitle}>
                  <Link href={setHref} className={styles.setTitleLink}>
                    {cardTitle}
                  </Link>
                </h3>

                <div className={styles.setMeta}>
                  <span>
                    {paper.questionCount}{' '}
                    {paper.questionCount === 1 ? 'question' : 'questions'}
                  </span>
                  <span>· Cycle {paper.examCycleYear}</span>
                  {paper.verificationStatus !== 'verified' && (
                    <span>· Pending verification</span>
                  )}
                </div>

                <div className={styles.setActions}>
                  <Link
                    href={setHref}
                    className={`button button-secondary ${styles.startButton}`}
                  >
                    <span>
                      {paper.isTimed ? 'View timed paper' : 'View practice set'}
                    </span>
                    <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <DisplayAdPlacement placement="mock-test-feed" slotId="3781520101" />

      <section
        className={paperStyles.section}
        aria-labelledby="section-topic-practice-heading"
      >
        <h2
          id="section-topic-practice-heading"
          className={styles.sectionHeading}
        >
          Practice by section &amp; topic
        </h2>
        <div className={styles.questionStack}>
          {data.sections
            .filter((section) => section.questionCount > 0)
            .map((section) => {
              const sectionTopics = data.topics.filter(
                (topic) =>
                  topic.sectionId === section.sectionId &&
                  topic.questionCount > 0,
              );
              return (
                <section
                  key={section.sectionId}
                  className={styles.setCard}
                  aria-labelledby={`section-${section.sectionId}-heading`}
                >
                  <div className={styles.setCardHeader}>
                    <div>
                      <h3
                        id={`section-${section.sectionId}-heading`}
                        className={styles.setTitle}
                      >
                        {section.label}
                      </h3>
                      <div className={styles.setMeta}>
                        <span>
                          {section.questionCount}{' '}
                          {section.questionCount === 1
                            ? 'question'
                            : 'questions'}
                        </span>
                      </div>
                    </div>
                    <Link
                      href={`/mock-tests/${data.exam.examKey}/${section.setSlug}`}
                      className="button button-secondary"
                    >
                      Practice section
                    </Link>
                  </div>

                  {sectionTopics.length > 0 ? (
                    <div className={styles.topicGrid}>
                      {sectionTopics.map((topic) => (
                        <div key={topic.setSlug} className={styles.topicCard}>
                          <div>
                            <div className={styles.topicTitle}>
                              {topic.label}
                            </div>
                            <div className="small muted">
                              {topic.questionCount}{' '}
                              {topic.questionCount === 1
                                ? 'question'
                                : 'questions'}
                            </div>
                          </div>
                          <Link
                            href={`/mock-tests/${data.exam.examKey}/${topic.setSlug}`}
                            className="control-pill"
                          >
                            Practice
                          </Link>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </section>
              );
            })}
        </div>
      </section>

      <div className={paperStyles.adBuffer}>
        <DisplayAdPlacement placement="mock-test-promo" houseAd />
      </div>
    </div>
  );
}

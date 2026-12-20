import React from 'react';
import Link from 'next/link';
import type { MockTestExamPageData } from '../../src/lib/mock-tests';
import { DisplayAdPlacement } from '../jobs/ad-placement-preview';
import paperStyles from '../papers/papers.module.css';
import styles from './mock-tests.module.css';

export function MockTestExamView({ data }: { data: MockTestExamPageData }) {
  const firstTimedPaper = data.sourcePapers.find((paper) => paper.isTimed);
  const hasTimedPapers = Boolean(firstTimedPaper);
  const timedMarkingLabel = firstTimedPaper?.markingLabel ?? '+3/−1';
  return (
    <div className={paperStyles.page}>
      <nav
        className={`small muted ${paperStyles.breadcrumb}`}
        aria-label="Breadcrumb"
      >
        <Link href="/mock-tests">Mock tests</Link>
        {' › '}
        <span>{data.exam.groupLabel}</span>
        {' › '}
        <span aria-current="page">{data.exam.examName}</span>
      </nav>

      <header className={paperStyles.header}>
        <h1>{data.exam.examName} practice sets</h1>
        <p className="muted">
          {data.exam.examFullName} · {data.totalQuestions}{' '}
          {data.totalQuestions === 1 ? 'question' : 'questions'} available ·{' '}
          {hasTimedPapers
            ? `Timed papers (${timedMarkingLabel}); draft papers, section & topic practice are untimed`
            : 'Untimed practice'}
        </p>
      </header>

      <section aria-labelledby="previous-year-sets-heading">
        <h2 id="previous-year-sets-heading" className={styles.sectionHeading}>
          Previous-year practice sets
        </h2>
        <div className={styles.setGrid}>
          {data.sourcePapers.map((paper) => (
            <article key={paper.id} className={styles.setCard}>
              <div className={styles.setCardHeader}>
                <span className="badge">
                  {paper.stageLabel} · {paper.paperTypeLabel}
                </span>
                <span className={paperStyles.badge}>
                  {paper.isTimed
                    ? `Timed · ${Math.round((paper.durationSeconds ?? 8100) / 60)} min · ${paper.markingLabel ?? '+3/−1'}`
                    : 'Untimed practice'}
                </span>
              </div>

              <h3 className={styles.setTitle}>{paper.title}</h3>

              <div className={styles.setMeta}>
                <span>Cycle {paper.examCycleYear}</span>
                <span>
                  · {paper.questionCount}{' '}
                  {paper.questionCount === 1 ? 'question' : 'questions'}
                </span>
                {paper.verificationStatus !== 'verified' && (
                  <span>· Answer key pending verification</span>
                )}
                {paper.sittingDate ? <span>· {paper.sittingDate}</span> : null}
              </div>

              <div className={styles.setActions}>
                <Link
                  href={`/mock-tests/${data.exam.examKey}/${paper.setSlug}`}
                  className={`button button-primary ${styles.startButton}`}
                >
                  <span>
                    {paper.isTimed ? 'View timed paper' : 'View practice set'}
                  </span>
                  <span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          ))}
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
                        <span>· Untimed practice</span>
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
                                : 'questions'}{' '}
                              · Untimed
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
    </div>
  );
}

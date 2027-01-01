import React from 'react';
import Link from 'next/link';
import type { MockTestExamPageData } from '../../src/lib/mock-tests';
import { splitSourcePapers } from '../../src/lib/mock-test-display';
import { DisplayAdPlacement } from '../jobs/ad-placement-preview';
import { MyAttemptsLink } from './my-attempts-link';
import { ActionButton } from '../ui/action-button';
import { JumpNav } from '../ui/jump-nav';
import { PaperCards } from './paper-cards';
import paperStyles from '../papers/papers.module.css';
import styles from './mock-tests.module.css';

// Said at the top, because phone users rarely scroll far enough to find topics.
const PRACTICE_SECTIONS = [
  { id: 'full-papers', label: 'Full papers' },
  { id: 'topic-practice', label: 'Section & topic wise' },
] as const;

export function MockTestExamView({ data }: { data: MockTestExamPageData }) {
  const { full, short } = splitSourcePapers(data.sourcePapers);
  const firstTimedPaper = full.find((paper) => paper.isTimed);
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
        <div className={styles.headerActions}>
          <ActionButton
            variant="tint"
            href={`/mock-tests/${data.exam.examKey}/mistakes`}
          >
            <span aria-hidden="true">↻</span>
            <span>Retry my mistakes</span>
            <span aria-hidden="true">→</span>
          </ActionButton>
          <MyAttemptsLink />
        </div>
      </header>

      <JumpNav sections={PRACTICE_SECTIONS} className={styles.practiceNav!} />

      <section
        id="full-papers"
        className={styles.jumpTarget}
        aria-labelledby="previous-year-sets-heading"
      >
        <h2 id="previous-year-sets-heading" className={styles.sectionHeading}>
          Previous-year practice sets
        </h2>
        <PaperCards papers={full} exam={data.exam} />
        {short.length > 0 ? (
          <>
            <h2 className={styles.sectionHeading}>Shorter practice sets</h2>
            <PaperCards papers={short} exam={data.exam} />
          </>
        ) : null}
      </section>

      <DisplayAdPlacement placement="mock-test-feed" slotId="3781520101" />

      <section
        id="topic-practice"
        className={`${paperStyles.section} ${styles.jumpTarget}`}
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
                    <details className={styles.topics}>
                      <summary>
                        {sectionTopics.length}{' '}
                        {sectionTopics.length === 1 ? 'topic' : 'topics'}
                      </summary>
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
                    </details>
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

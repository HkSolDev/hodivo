import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getMockTestExamPage } from '../../../src/lib/mock-tests';
import paperStyles from '../../../components/papers/papers.module.css';
import styles from '../../../components/mock-tests/mock-tests.module.css';

export async function generateMetadata(props: {
  params: Promise<{ examKey: string }>;
}): Promise<Metadata> {
  const { examKey } = await props.params;
  const data = getMockTestExamPage(examKey);
  if (!data) {
    return {
      title: 'Exam Not Found',
      robots: { index: false, follow: false },
    };
  }
  return {
    title: `${data.exam.examName} Mock Tests & Question Bank`,
    description: `${data.exam.examFullName} local practice sets by paper, section, and topic.`,
    robots: { index: false, follow: false },
  };
}

export default async function MockTestExamPage(props: {
  params: Promise<{ examKey: string }>;
}) {
  const { examKey } = await props.params;
  const data = getMockTestExamPage(examKey);
  if (!data) {
    notFound();
  }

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
          {data.exam.examFullName} · {data.totalQuestions} questions available ·
          Local preview with derived answers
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
                  Local preview · Derived answers
                </span>
              </div>

              <h3 className={styles.setTitle}>{paper.title}</h3>

              <div className={styles.setMeta}>
                <span>Cycle {paper.examCycleYear}</span>
                <span>· {paper.questionCount} questions</span>
                {paper.sittingDate ? (
                  <span>· Draft sitting {paper.sittingDate}</span>
                ) : null}
              </div>

              <div className={styles.setActions}>
                <Link
                  href={`/mock-tests/${data.exam.examKey}/${paper.setSlug}`}
                  className={`button button-primary ${styles.startButton}`}
                >
                  <span>Start practice</span>
                  <span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section
        className={paperStyles.section}
        aria-labelledby="section-practice-heading"
      >
        <h2 id="section-practice-heading" className={styles.sectionHeading}>
          Practice by section
        </h2>
        <div className={styles.setGrid}>
          {data.sections.map((section) => (
            <article key={section.sectionId} className={styles.setCard}>
              <h3 className={styles.setTitle}>{section.label}</h3>
              <div className={styles.setMeta}>
                <span>
                  {section.questionCount}{' '}
                  {section.questionCount === 1 ? 'question' : 'questions'}
                </span>
                <span>· Untimed</span>
              </div>
              <div className={styles.setActions}>
                <Link
                  href={`/mock-tests/${data.exam.examKey}/${section.setSlug}`}
                  className="button button-secondary"
                >
                  Practice section
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section
        className={paperStyles.section}
        aria-labelledby="topic-practice-heading"
      >
        <h2 id="topic-practice-heading" className={styles.sectionHeading}>
          Topics available
        </h2>
        <div className={styles.topicGrid}>
          {data.topics.map((topic) => (
            <div key={topic.setSlug} className={styles.topicCard}>
              <div>
                <div className={styles.topicTitle}>{topic.label}</div>
                <div className="small muted">
                  {topic.sectionLabel} · {topic.questionCount}{' '}
                  {topic.questionCount === 1 ? 'question' : 'questions'}
                </div>
              </div>
              {topic.questionCount > 0 ? (
                <Link
                  href={`/mock-tests/${data.exam.examKey}/${topic.setSlug}`}
                  className="control-pill"
                >
                  Practice
                </Link>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

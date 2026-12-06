import React from 'react';
import Link from 'next/link';
import { publicPageMetadata } from '../../../components/jobs/job-sharing';
import styles from '../../../components/papers/papers.module.css';
import {
  CHSL_MATHS_PRACTICE_PATH,
  chslMathsQuestions,
} from '../../../lib/chsl-maths-practice';
import practiceStyles from './practice.module.css';

export function generateMetadata() {
  return publicPageMetadata({
    title: 'SSC CHSL Tier-I Maths Practice: 20 Questions | Hodivo',
    description:
      'Try 20 original SSC CHSL Tier-I Quantitative Aptitude questions in English and Hindi, with step-by-step solutions.',
    pathname: CHSL_MATHS_PRACTICE_PATH,
    origin: process.env.SITE_URL,
  });
}

export default function ChslMathsPracticePage() {
  return (
    <div className={styles.page}>
      <nav
        className={`small muted ${styles.breadcrumb}`}
        aria-label="Breadcrumb"
      >
        <Link href="/papers">Previous year papers</Link>
        {' › '}
        <span aria-current="page">SSC CHSL Maths Practice</span>
      </nav>
      <header className={styles.header}>
        <h1>SSC CHSL Tier-I Maths Practice</h1>
        <p>
          20 original questions in English and Hindi. This is not an official
          previous-year paper.
        </p>
        <p lang="hi">
          20 मौलिक अभ्यास प्रश्न, अंग्रेज़ी और हिंदी में। यह पिछले वर्ष का
          आधिकारिक प्रश्नपत्र नहीं है।
        </p>
      </header>
      <ol className={practiceStyles.questions}>
        {chslMathsQuestions.map((question, index) => (
          <li key={question.en}>
            <article
              className={styles.card}
              aria-labelledby={`question-${index + 1}`}
            >
              <span className={styles.badge}>{question.topic}</span>
              <h2 id={`question-${index + 1}`}>
                {index + 1}. {question.en}
              </h2>
              <p lang="hi">{question.hi}</p>
              <ol type="A" className={practiceStyles.choices}>
                {question.options.map((option) => (
                  <li key={option}>{option}</li>
                ))}
              </ol>
              <details>
                <summary className={practiceStyles.summary}>
                  Show solution <span lang="hi">/ हल देखें</span>
                </summary>
                <p>
                  <strong>
                    {String.fromCharCode(65 + question.answer)}.{' '}
                    {question.options[question.answer]}
                  </strong>
                </p>
                <p>{question.solution.en}</p>
                <p lang="hi">{question.solution.hi}</p>
              </details>
            </article>
          </li>
        ))}
      </ol>
    </div>
  );
}

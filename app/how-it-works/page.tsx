import type { Metadata } from 'next';
import Link from 'next/link';
import { CommunityPrompt } from '../../components/community/community-prompt';
import {
  HOW_IT_WORKS_SEO_DESCRIPTION,
  HOW_IT_WORKS_SEO_TITLE,
  publicPageMetadata,
} from '@/components/jobs/job-sharing';
import styles from './how-it-works.module.css';

type StepAction = {
  href: string;
  label: string;
  prefetch?: false;
};

type WorkflowStep = {
  number: string;
  title: string;
  summary: string;
  actions: readonly StepAction[];
};

const WORKFLOW_STEPS: readonly WorkflowStep[] = [
  {
    number: '01',
    title: 'Filter live government notifications',
    summary:
      'Narrow open recruitments by qualification, state, search term, or closing date—or browse clean hubs and past drives in the archive.',
    actions: [{ href: '/jobs', label: 'Browse jobs directory →' }],
  },
  {
    number: '02',
    title: 'Compare rules with your profile',
    summary:
      'Save your education, category, and date of birth once to highlight roles where your profile lines up cleanly and bookmark deadlines to track.',
    actions: [
      { href: '/profile', label: 'Check eligibility with your profile →' },
    ],
  },
  {
    number: '03',
    title: 'Practise typing & resize application files',
    summary:
      'Train with timed English and Hindi typing passages, official exam simulations, and private browser-side photo and signature resizing.',
    actions: [
      { href: '/typing', label: 'Open typing practice →' },
      { href: '/tools/prepare-file', label: 'Resize files →', prefetch: false },
    ],
  },
  {
    number: '04',
    title: 'Prepare and track your progress',
    summary:
      'Follow a government exam syllabus topic by topic or a corporate role stage by stage, and tick off what you finish. Sign in to keep it across devices.',
    actions: [
      { href: '/prepare/government', label: 'Government exams →' },
      { href: '/corporate/prepare', label: 'Corporate roles →' },
    ],
  },
  {
    number: '05',
    title: 'Verify directly on the official notice',
    summary:
      'Every listing points back to official board announcements and PDFs. Incomplete or conditional fields always prompt you to verify before applying.',
    actions: [{ href: '/jobs/closed', label: 'Explore closed jobs archive →' }],
  },
];

const VERIFY_CHECKLIST: readonly string[] = [
  'Exact age-reckoning date and category or ex-serviceman relaxation rules',
  'Subject combinations, percentage cutoffs, or trade certificates',
  'Application closing time, fee exemptions, and any later corrigenda',
];

export function generateMetadata(): Metadata {
  return publicPageMetadata({
    title: HOW_IT_WORKS_SEO_TITLE,
    description: HOW_IT_WORKS_SEO_DESCRIPTION,
    pathname: '/how-it-works',
    // Hidden until it describes the product as it is.
    robots: { index: false, follow: true },
    origin: process.env.SITE_URL,
  });
}

export default function HowItWorksPage() {
  return (
    <section
      id="how-it-works"
      className={styles.page}
      aria-labelledby="how-title"
    >
      <header className={styles.hero}>
        <p className="eyebrow">How Hodivo works</p>
        <h1 id="how-title" className={styles.title}>
          Every step from notification to exam day.
        </h1>
        <p className={styles.subtitle}>
          Hodivo organizes Indian government job notices, compares saved
          eligibility rules with your profile, and keeps typing and document
          tools ready before deadlines close. It also lists corporate jobs from
          employers&apos; own career pages.
        </p>
      </header>

      <ol className={styles.grid}>
        {WORKFLOW_STEPS.map((step) => (
          <li key={step.number} className={styles.card}>
            <p className={styles.stepNum}>{step.number}</p>
            <h2 className={styles.cardTitle}>{step.title}</h2>
            <p className={styles.cardBody}>{step.summary}</p>
            <div className={styles.cardLinks}>
              {step.actions.map((action) => (
                <Link
                  key={action.href}
                  href={action.href}
                  prefetch={action.prefetch}
                  className={styles.cardLink}
                >
                  {action.label}
                </Link>
              ))}
            </div>
          </li>
        ))}
      </ol>

      <div className={styles.verifyBox}>
        <h2 className={styles.verifyTitle}>
          Always verify in the official notice
        </h2>
        <p className={styles.cardBody}>
          A match on Hodivo is a clean starting point, not a final eligibility
          ruling. Before paying any fee or submitting a form, check:
        </p>
        <ul className={styles.verifyList}>
          {VERIFY_CHECKLIST.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>

      <div className={styles.verifyBox}>
        <h2 className={styles.verifyTitle}>Looking for a corporate job?</h2>
        <p className={styles.cardBody}>
          Hodivo collects recent openings from company career pages, summarises
          them with AI help, and takes down jobs it finds closed. Filter by
          country, follow a learning path for the role, and apply on the
          employer&apos;s own page.
        </p>
        <div className={styles.cardLinks}>
          <Link href="/corporate/jobs" className={styles.cardLink}>
            Browse corporate jobs →
          </Link>
          <Link href="/corporate/prepare" className={styles.cardLink}>
            See learning paths →
          </Link>
        </div>
      </div>

      <div className={styles.actions}>
        <Link className="button button-primary" href="/">
          Browse open jobs
        </Link>
        <Link className="button" href="/jobs">
          Jobs directory
        </Link>
      </div>
      <CommunityPrompt placement="how-it-works" />
    </section>
  );
}

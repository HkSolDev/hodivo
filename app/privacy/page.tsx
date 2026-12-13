import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import styles from '../how-it-works/how-it-works.module.css';

export const metadata = publicPageMetadata({
  title: 'Privacy',
  description:
    'How Hodivo uses account data, site analytics, and files you resize.',
  pathname: '/privacy',
});

export default function PrivacyPage() {
  return (
    <article className={styles.page}>
      <header className={styles.hero}>
        <h1 className={styles.title}>Privacy</h1>
        <p className={styles.subtitle}>
          Browse jobs, exam updates, and papers without signing in.
        </p>
        <p className="small muted">Last updated 13 December 2026</p>
      </header>
      <section className={styles.hero}>
        <h2 className={styles.cardTitle}>Does Hodivo upload my files?</h2>
        <p className={styles.cardBody}>
          The <Link href="/tools/prepare-file">file resizer and PDF tool</Link>{' '}
          process your files in your browser. Hodivo does not upload or store
          the files you select in those tools.
        </p>
      </section>
      <section className={styles.hero}>
        <h2 className={styles.cardTitle}>
          What does Hodivo store when I sign in?
        </h2>
        <p className={styles.cardBody}>
          Hodivo uses your email address to identify your account and session
          information to keep you signed in. Your account may also include the
          name supplied by your sign-in provider. If you save a job, Hodivo
          stores that bookmark so you can find it again.
        </p>
        <p className={styles.cardBody}>
          If you choose to fill in an eligibility profile or save a typing
          attempt, Hodivo stores those details for that feature.
        </p>
        <p className={styles.cardBody}>
          When a typing result appears on the leaderboard, your display name and
          score can be visible to other visitors.
        </p>
      </section>
      <section className={styles.hero}>
        <h2 className={styles.cardTitle}>Does Hodivo use analytics?</h2>
        <p className={styles.cardBody}>
          Hodivo uses Vercel Analytics and Speed Insights to understand visits
          and performance on selected public pages. Hodivo strips query strings
          and fragments from the page URLs it sends through these tools.
        </p>
      </section>
      <section className={styles.hero}>
        <h2 className={styles.cardTitle}>What happens when I follow a link?</h2>
        <p className={styles.cardBody}>
          Official application portals, YouTube, and other external sites handle
          your information under their own policies. Enter recruitment
          credentials only on the official portal.
        </p>
      </section>
    </article>
  );
}

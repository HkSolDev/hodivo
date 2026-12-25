import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import styles from './legal.module.css';

export const metadata = publicPageMetadata({
  title: 'Privacy',
  description:
    'How Hodivo handles account data, cookies, advertising, page-view counts, and browser-based tools.',
  pathname: '/privacy',
});

export default function PrivacyPage() {
  return (
    <article className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Legal &amp; privacy</p>
        <h1 className={styles.title}>Privacy</h1>
        <p className={styles.subtitle}>
          Browse jobs, exam updates, and papers without signing in.
        </p>
        <p className={styles.updated}>Last updated 25 December 2026</p>
      </header>

      <div className={styles.sections}>
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>Does Hodivo upload my files?</h2>
          <p className={styles.body}>
            The{' '}
            <Link href="/tools/prepare-file">file resizer and PDF tool</Link>{' '}
            process your files in your browser. Hodivo does not upload or store
            the files you select in those tools.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>
            What does Hodivo store when I sign in?
          </h2>
          <p className={styles.body}>
            Hodivo uses your email address to identify your account and session
            information to keep you signed in. Your account may also include the
            name supplied by your sign-in provider. If you save a job, Hodivo
            stores that bookmark so you can find it again.
          </p>
          <p className={styles.body}>
            If you choose to fill in an eligibility profile or save a typing
            attempt, Hodivo stores those details for that feature.
          </p>
          <p className={styles.body}>
            When a typing result appears on the leaderboard, your display name
            and score can be visible to other visitors.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>How does Hodivo count views?</h2>
          <p className={styles.body}>
            Hodivo uses Cloudflare to count aggregate page views and keep the
            site fast and secure. No Vercel Analytics or Speed Insights are used
            on Hodivo.
          </p>
        </section>

        <section className={styles.highlightCard} id="advertising-and-cookies">
          <h2 className={styles.sectionTitle}>Advertising and cookies</h2>
          <p className={styles.body}>
            Hodivo displays ads served by Google AdSense (publisher ID{' '}
            <code>ca-pub-5030362193091967</code>). Third-party vendors,
            including Google, use cookies (including the DoubleClick and
            ad-serving cookies) to serve ads based on a visitor&apos;s prior
            visits to Hodivo or other websites.
          </p>
          <p className={styles.body}>
            You can opt out of personalized advertising by visiting{' '}
            <a
              href="https://adssettings.google.com"
              target="_blank"
              rel="noopener noreferrer"
            >
              Google Ads Settings
            </a>
            . For more information about how Google uses cookies in advertising,
            visit{' '}
            <a
              href="https://www.google.com/policies/technologies/ads/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Google&apos;s Advertising Policies
            </a>
            .
          </p>
          <p className={styles.body}>
            Hodivo Direct sponsored ads are contextual and never use caste,
            category, disability, date of birth, or other sensitive eligibility
            details for ad targeting.
          </p>
          <p className={styles.body}>
            Hodivo also uses first-party functional cookies: sign-in session
            cookies to keep you logged in, and <code>hodivo_mock_owner</code>,
            which stores an anonymous browser token so guests can keep their
            mock-test attempts.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>
            What happens when I follow a link?
          </h2>
          <p className={styles.body}>
            Official application portals, YouTube, and other external sites
            handle your information under their own policies. Enter recruitment
            credentials only on the official portal.
          </p>
        </section>

        <section className={styles.card} id="privacy-enquiries">
          <h2 className={styles.sectionTitle}>Privacy enquiries</h2>
          <p className={styles.body}>
            For privacy questions or requests, email{' '}
            <a href="mailto:ads@alerts.hodivo.app">ads@alerts.hodivo.app</a>.
          </p>
        </section>
      </div>
    </article>
  );
}

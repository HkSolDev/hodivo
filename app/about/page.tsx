import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import styles from '../privacy/legal.module.css';

export const metadata = publicPageMetadata({
  title: 'About Hodivo',
  description:
    'About Hodivo — an independent Indian government jobs, exam updates, previous-year papers, mock tests, typing practice, and file preparation platform.',
  pathname: '/about',
});

export default function AboutPage() {
  return (
    <article className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>About</p>
        <h1 className={styles.title}>About Hodivo</h1>
        <p className={styles.subtitle}>
          An independent platform built in India to help candidates track
          government job notices and prepare for exams in one clean place.
        </p>
      </header>

      <div className={styles.sections}>
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>Our mission</h2>
          <p className={styles.body}>
            Government recruitment notifications are often scattered across
            dozens of board portals and hard-to-read PDFs. Hodivo brings open
            jobs, exam updates, previous-year papers, and practical exam-day
            tools together so candidates can spend less time searching and more
            time preparing.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>What Hodivo provides</h2>
          <ul className={styles.list}>
            <li>
              <Link href="/jobs">Jobs directory</Link> and{' '}
              <Link href="/jobs/closed">closed jobs archive</Link> organized by
              qualification, state, and closing date.
            </li>
            <li>
              <Link href="/exam-updates">Exam updates</Link> covering admit
              cards, answer keys, results, and important notice changes.
            </li>
            <li>
              <Link href="/papers">Previous-year papers</Link> and exam
              resources for revision.
            </li>
            <li>
              <Link href="/mock-tests">Mock tests</Link> for timed practice.
            </li>
            <li>
              <Link href="/typing">Typing practice</Link>,{' '}
              <Link href="/typing/exam">exam simulations</Link>, progress
              tracking, and leaderboards for skill-test preparation.
            </li>
            <li>
              <Link href="/tools/prepare-file">
                Browser-side photo, signature, and PDF resizer
              </Link>{' '}
              that prepares application files privately without uploading them.
            </li>
          </ul>
        </section>

        <section className={styles.highlightCard}>
          <h2 className={styles.sectionTitle}>
            Independence &amp; verification
          </h2>
          <p className={styles.body}>
            Hodivo is an independent informational platform based in India. It
            is not affiliated with, endorsed by, or operated by any central or
            state government agency or recruitment board.
          </p>
          <p className={styles.body}>
            Summaries are provided to help candidates read notices faster.
            Always verify eligibility rules, age cutoffs, fees, deadlines, and
            corrigenda directly on the official recruiting board notice before
            applying or paying.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>Get in touch</h2>
          <p className={styles.body}>
            Found an error in a listing, want to advertise, or need help with a
            policy question? Visit our <Link href="/contact">Contact page</Link>{' '}
            or read <Link href="/how-it-works">How Hodivo works</Link>.
          </p>
        </section>
      </div>
    </article>
  );
}

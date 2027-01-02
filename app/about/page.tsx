import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import styles from '../privacy/legal.module.css';

export const metadata = publicPageMetadata({
  title: 'About Hodivo',
  description:
    'About Hodivo — an independent platform for Indian government jobs and exam preparation, and for corporate jobs from employers’ own career pages.',
  pathname: '/about',
});

export default function AboutPage() {
  return (
    <article className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>About</p>
        <h1 className={styles.title}>About Hodivo</h1>
        <p className={styles.subtitle}>
          An independent platform built in India to help people find government
          and corporate jobs and prepare for them in one clean place.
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
          <p className={styles.body}>
            Corporate jobs are just as scattered, across many company career
            pages. Hodivo collects recent openings from those pages in several
            countries and links you to the employer to apply.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>What Hodivo provides</h2>
          <ul className={styles.list}>
            <li>
              <Link href="/corporate/jobs">Corporate jobs</Link> from
              employers&apos; own career pages, and{' '}
              <Link href="/corporate/prepare">learning paths</Link> to prepare
              for those roles.
            </li>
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
              <Link href="/mock-tests">Mock tests</Link> for timed practice,
              with an AI tutor (beta) that explains questions after you submit.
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
            state government agency or recruitment board, or by the employers
            whose jobs it lists.
          </p>
          <p className={styles.body}>
            Corporate listings are summarised with AI help and can contain
            mistakes. Check the role and apply on the employer&apos;s own page.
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
            policy question? Visit our <Link href="/contact">Contact page</Link>
            .
          </p>
        </section>
      </div>
    </article>
  );
}

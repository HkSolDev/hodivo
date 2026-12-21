import React from 'react';

import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import styles from '../how-it-works/how-it-works.module.css';

const applicationEmail = 'ads@alerts.hodivo.app';
const applicationLink =
  `mailto:${applicationEmail}?subject=${encodeURIComponent('Hodivo ad campaign')}` +
  `&body=${encodeURIComponent('Name or business:\r\nAd text or attached image:\r\nDestination link:\r\nProposed budget:')}`;

export const metadata = publicPageMetadata({
  title: 'Terms',
  description:
    'What Hodivo provides and what to verify before applying for a government job.',
  pathname: '/terms',
});

export default function TermsPage() {
  return (
    <article className={styles.page}>
      <header className={styles.hero}>
        <h1 className={styles.title}>Terms</h1>
        <p className={styles.subtitle}>
          Find government job updates and prepare for the exam in one place.
        </p>
        <p className="small muted">Last updated 20 December 2026</p>
      </header>
      <section className={styles.hero}>
        <h2 className={styles.cardTitle}>What can I do on Hodivo?</h2>
        <p className={styles.cardBody}>
          Find <Link href="/jobs">jobs</Link> and{' '}
          <Link href="/exam-updates">results and admit cards</Link>, read{' '}
          <Link href="/papers">previous-year papers</Link>, watch preparation
          videos where available, and practise{' '}
          <Link href="/typing">exam typing</Link>.
        </p>
      </section>
      <section className={styles.hero}>
        <h2 className={styles.cardTitle}>Who decides whether I can apply?</h2>
        <p className={styles.cardBody}>
          The recruiting body sets eligibility, fees, deadlines, and selection
          rules. Hodivo summarizes notices to help you understand them. Check
          the official notice and any corrections before applying or paying.
          Submit your application through the official portal linked by the
          recruiting body.
        </p>
      </section>
      <section className={styles.hero}>
        <h2 className={styles.cardTitle}>
          What about study resources and external links?
        </h2>
        <p className={styles.cardBody}>
          Papers, videos, and study resources may be provided by other
          organizations. Their availability and terms can change. Some study
          resource links may earn Hodivo a commission. As an Amazon Associate,
          Hodivo earns from qualifying purchases.
        </p>
      </section>
      <section className={styles.hero}>
        <h2 className={styles.cardTitle}>How should I use my account?</h2>
        <p className={styles.cardBody}>
          Use your own account and protect your sign-in details. Respect the
          rights of other users and the publishers of the materials you access.
        </p>
      </section>
      <section className={styles.hero} id="advertising">
        <h2 className={styles.cardTitle}>Advertising on Hodivo</h2>
        <p className={styles.cardBody}>
          The <Link href="/advertise">advertising guide</Link> shows sample
          placements and lets you create an ad.
        </p>
        <p className={styles.cardBody}>
          <a href={applicationLink}>Apply to run a paid campaign</a> by emailing{' '}
          {applicationEmail} with your name or business, ad text or image,
          destination link, and proposed budget. Hodivo reviews requests and
          confirms pricing, placement, and billing terms before payment.
        </p>
        <p className={styles.cardBody}>
          Use images and text you have permission to publish. Describe your
          offer accurately and link to a page where readers can learn about it.
          For campaign or billing enquiries, email {applicationEmail}.
        </p>
      </section>
    </article>
  );
}

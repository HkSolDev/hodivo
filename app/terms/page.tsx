import React from 'react';
import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import styles from '../privacy/legal.module.css';

const applicationEmail = 'contact@hodivo.app';
const applicationLink =
  `mailto:${applicationEmail}?subject=${encodeURIComponent('Hodivo ad campaign')}` +
  `&body=${encodeURIComponent('Name or business:\r\nAd text or attached image:\r\nDestination link:\r\nProposed budget:')}`;
const copyrightLink = `mailto:${applicationEmail}?subject=${encodeURIComponent('Copyright or takedown request')}`;

export const metadata = publicPageMetadata({
  title: 'Terms',
  description:
    'What Hodivo provides and what to verify before applying for a government or corporate job.',
  pathname: '/terms',
});

export default function TermsPage() {
  return (
    <article className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Legal &amp; terms</p>
        <h1 className={styles.title}>Terms</h1>
        <p className={styles.subtitle}>
          Find government and corporate jobs and prepare in one place.
        </p>
        <p className={styles.updated}>Last updated 27 December 2026</p>
      </header>

      <div className={styles.sections}>
        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>What can I do on Hodivo?</h2>
          <p className={styles.body}>
            Find <Link href="/jobs">jobs</Link> and{' '}
            <Link href="/exam-updates">results and admit cards</Link>, read{' '}
            <Link href="/papers">previous-year papers</Link>, watch preparation
            videos where available, and practise{' '}
            <Link href="/typing">exam typing</Link>.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>
            Who decides whether I can apply?
          </h2>
          <p className={styles.body}>
            The recruiting body sets eligibility, fees, deadlines, and selection
            rules. Hodivo summarizes notices to help you understand them. Check
            the official notice and any corrections before applying or paying.
            Submit your application through the official portal linked by the
            recruiting body.
          </p>
        </section>

        <section className={styles.card} id="corporate-jobs">
          <h2 className={styles.sectionTitle}>What about corporate jobs?</h2>
          <p className={styles.body}>
            Corporate job listings are collected from employers&apos; own career
            pages and summarised with AI help. They may be wrong or out of date.
            The employer&apos;s page decides. You apply on the employer&apos;s
            site.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>
            What about study resources and external links?
          </h2>
          <p className={styles.body}>
            Papers, videos, and study resources may be provided by other
            organizations. Their availability and terms can change. Some study
            resource links may earn Hodivo a commission. As an Amazon Associate,
            Hodivo earns from qualifying purchases.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>How should I use my account?</h2>
          <p className={styles.body}>
            Use your own account and protect your sign-in details. Respect the
            rights of other users and the publishers of the materials you
            access.
          </p>
        </section>

        <section className={styles.highlightCard} id="advertising">
          <h2 className={styles.sectionTitle}>Advertising on Hodivo</h2>
          <p className={styles.body}>
            The <Link href="/advertise">advertising guide</Link> shows sample
            placements and lets you create an ad.
          </p>
          <p className={styles.body}>
            Self-serve campaigns go live automatically after payment with no
            pre-launch review queue. Hodivo may pause or reject an ad if it is
            annoying, misleading, or abusive. For campaign or billing enquiries,
            email <a href={applicationLink}>{applicationEmail}</a>.
          </p>
          <p className={styles.body}>
            Use images and text you have permission to publish. Describe your
            offer accurately and link to a page where readers can learn about
            it.
          </p>
        </section>

        <section className={styles.card} id="copyright">
          <h2 className={styles.sectionTitle}>
            Copyright and takedown requests
          </h2>
          <p className={styles.body}>
            Official recruitment notices, trademarks, and logos belong to their
            respective recruiting bodies. Third-party study materials remain the
            property of their publishers.
          </p>
          <p className={styles.body}>
            For copyright, attribution, or takedown requests, email{' '}
            <a href={copyrightLink}>{applicationEmail}</a>.
          </p>
        </section>
      </div>
    </article>
  );
}

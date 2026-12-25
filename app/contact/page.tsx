import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { COMMUNITY_PLATFORMS } from '@/frontend/community-links';
import styles from '../privacy/legal.module.css';

const contactEmail = 'ads@alerts.hodivo.app';

export const metadata = publicPageMetadata({
  title: 'Contact Hodivo',
  description:
    'Contact Hodivo for job listing corrections, support, advertising, privacy enquiries, or copyright and takedown requests.',
  pathname: '/contact',
});

export default function ContactPage() {
  return (
    <article className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Contact</p>
        <h1 className={styles.title}>Contact Hodivo</h1>
        <p className={styles.subtitle}>
          Questions, listing corrections, advertising enquiries, or policy
          requests — reach us directly by email.
        </p>
      </header>

      <div className={styles.sections}>
        <section className={styles.highlightCard}>
          <h2 className={styles.sectionTitle}>Email</h2>
          <p className={styles.body}>
            Write to us at <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
            .
          </p>
          <p className={styles.body}>
            We are based in India and typically respond within 24–48 hours.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>How can we help?</h2>
          <ul className={styles.list}>
            <li>
              <strong>Listing corrections:</strong>{' '}
              <a
                href={`mailto:${contactEmail}?subject=${encodeURIComponent('Listing correction')}`}
              >
                Report an incorrect deadline, link, or notice detail
              </a>
              . Please include the page URL and official notice reference.
            </li>
            <li>
              <strong>Advertising &amp; billing:</strong>{' '}
              <a
                href={`mailto:${contactEmail}?subject=${encodeURIComponent('Hodivo ad campaign')}`}
              >
                Ask about Hodivo Direct campaigns or billing
              </a>{' '}
              — or visit <Link href="/advertise">Advertise on Hodivo</Link>.
            </li>
            <li>
              <strong>Copyright &amp; takedown:</strong>{' '}
              <a
                href={`mailto:${contactEmail}?subject=${encodeURIComponent('Copyright or takedown request')}`}
              >
                Submit a copyright or attribution request
              </a>
              . See our <Link href="/terms#copyright">Terms</Link> for details.
            </li>
            <li>
              <strong>Privacy enquiries:</strong>{' '}
              <a
                href={`mailto:${contactEmail}?subject=${encodeURIComponent('Privacy enquiry')}`}
              >
                Ask a privacy or data question
              </a>
              . See our <Link href="/privacy">Privacy policy</Link>.
            </li>
          </ul>
        </section>

        {COMMUNITY_PLATFORMS.length > 0 ? (
          <section className={styles.card}>
            <h2 className={styles.sectionTitle}>Official channels</h2>
            <p className={styles.body}>
              Follow Hodivo updates on our community channels:
            </p>
            <ul className={styles.list}>
              {COMMUNITY_PLATFORMS.map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="me noopener noreferrer"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>Important note</h2>
          <p className={styles.body}>
            Hodivo is not a recruitment board and cannot check application
            status, edit submitted forms, or issue admit cards. For
            application-specific help, contact the official recruiting body
            directly.
          </p>
        </section>
      </div>
    </article>
  );
}

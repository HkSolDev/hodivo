import Link from 'next/link';
import { AnalyticsChoice } from '@/components/analytics/analytics-notice';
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
        <p className={styles.updated}>Last updated 2 January 2027</p>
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
          <p className={styles.body}>
            When you are signed in, saving a corporate job stores the job and
            the time. Clicking Apply also records it as applied, with the time.
            Hodivo does not send your application, so this does not confirm that
            you submitted one.
          </p>
          <p className={styles.body}>
            If you sign in, Hodivo may email you job and exam updates. Hodivo
            remembers which job section you are interested in to choose those
            emails, and you can change that on your{' '}
            <Link href="/profile">profile</Link>. Write to{' '}
            <a href="mailto:contact@hodivo.app">contact@hodivo.app</a> to stop
            them.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>Corporate jobs</h2>
          <p className={styles.body}>
            Hidden jobs are kept in your browser only.
          </p>
          <p className={styles.body}>
            The corporate jobs page uses Cloudflare&apos;s country estimate to
            pick a starting country.
          </p>
        </section>

        <section className={styles.card} id="ai-tutor">
          <h2 className={styles.sectionTitle}>What does the AI tutor store?</h2>
          <p className={styles.body}>
            After a mock test you can ask for an explanation or ask a question.
            Hodivo sends the question, your answer and what you type to
            Google&apos;s Gemini service to write the reply. It does not send
            your name or email address. Google may use what is sent to improve
            its services, depending on its terms.
          </p>
          <p className={styles.body}>
            Your chat messages are saved with your account and Hodivo may read
            them to improve the tutor, so do not type personal details.
            Explanations are shared with other students, without your name. Your
            thumbs up or down is saved with your account.
          </p>
          <p className={styles.body}>
            If your Google account has a profile photo, your browser loads it
            from Google to show it on your account button.
          </p>
        </section>

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>Study progress</h2>
          <p className={styles.body}>
            Topics and stages you mark done are kept in your browser. Anyone
            using the same browser can see them. When you sign in, what you mark
            is saved to your account so it follows you to other devices. Ticks
            made before signing in are added to your account only if you say
            yes.
          </p>
        </section>

        <section className={styles.card} id="analytics">
          <h2 className={styles.sectionTitle}>How does Hodivo count views?</h2>
          <p className={styles.body}>
            Hodivo uses Cloudflare to count aggregate page views and keep the
            site fast and secure.
          </p>
          <p className={styles.body}>
            If you accept, Hodivo also uses Google Analytics to understand which
            pages people use. It stays off until you accept. Google Analytics
            then sets the <code>_ga</code> and <code>_ga_*</code> cookies, which
            hold a random browser ID for up to two years. Google receives that
            ID, the page path, the site that sent you here, your approximate
            location, and your browser and device type.
          </p>
          <p className={styles.body}>
            Hodivo removes search text, filters, and attempt IDs from the page
            address before it is sent. It does not send your name, email
            address, date of birth, category, or eligibility details, and it
            does not measure your profile, results, saved jobs, or sign-in
            pages. Advertising features in Google Analytics are off.
          </p>
          <p className={styles.body}>
            Read{' '}
            <a
              href="https://policies.google.com/technologies/partner-sites"
              target="_blank"
              rel="noopener noreferrer"
            >
              how Google uses information from sites that use its services
            </a>
            . You can change your choice here at any time. Declining stops
            Google Analytics and deletes its cookies from this browser. This
            choice does not change advertising cookies, which are described
            below.
          </p>
          <AnalyticsChoice />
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
            When ads load, Google and its partners may read your IP address and
            use web beacons (small invisible images or scripts) along with
            cookies to show and measure ads. Read{' '}
            <a
              href="https://policies.google.com/technologies/partner-sites"
              target="_blank"
              rel="noopener noreferrer"
            >
              how Google uses this information
            </a>
            .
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
            cookies to keep you logged in, <code>hodivo_mock_owner</code>, which
            stores an anonymous browser token so guests can keep their mock-test
            attempts, and <code>hodivo_section</code>, which remembers whether
            you are browsing government or corporate jobs.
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
          <p className={styles.body}>
            Preparation videos play on the page with YouTube&apos;s
            privacy-enhanced player. Nothing loads from the player until you
            press play. Thumbnail images do load from YouTube when the stage is
            shown. When you press play, YouTube receives data under its own
            policy.
          </p>
        </section>

        <section className={styles.card} id="privacy-enquiries">
          <h2 className={styles.sectionTitle}>Privacy enquiries</h2>
          <p className={styles.body}>
            For privacy questions or requests, email{' '}
            <a href="mailto:contact@hodivo.app">contact@hodivo.app</a>.
          </p>
        </section>
      </div>
    </article>
  );
}

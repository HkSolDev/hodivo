import React from 'react';
import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { CreateAdButton } from './create-ad-button';
import { PlacementPreviews } from './placement-previews';
import styles from './advertise.module.css';

const applicationEmail = 'ads@alerts.hodivo.app';
const applicationLink =
  `mailto:${applicationEmail}?subject=${encodeURIComponent('Hodivo ad campaign')}` +
  `&body=${encodeURIComponent('Name or business:\r\nAd text or attached image:\r\nDestination link:\r\nProposed budget:')}`;

export const metadata = publicPageMetadata({
  title: 'Advertise on Hodivo',
  description:
    'Explore advertising on Hodivo for courses, coaching, and exam preparation. Preview placements and learn what you need to prepare a campaign.',
  pathname: '/advertise',
  robots: { index: true, follow: true },
});

export default function AdvertisePage() {
  return (
    <div className={`${styles.page} ${styles.publicPage}`}>
      <header>
        <div className={styles.intro}>
          <h1>Advertise on Hodivo</h1>
          <p>See how your ad could appear across Hodivo.</p>
          <p>
            Promote a course, coaching service, or study resource to people
            preparing for government exams.
          </p>
          <a
            className={`button button-primary ${styles.applicationButton}`}
            href={applicationLink}
          >
            Apply to run a paid campaign
          </a>
          <p>
            Email {applicationEmail} with your name or business, ad text or
            image, destination link, and proposed budget. We’ll review your
            request and confirm pricing and placement before payment.
          </p>
          <p>
            <Link href="/privacy">Privacy policy</Link>
            {' · '}
            <Link href="/terms#advertising">Advertising terms</Link>
          </p>
        </div>
        <CreateAdButton />
      </header>

      <PlacementPreviews />
    </div>
  );
}

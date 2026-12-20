import React from 'react';
import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { HODIVO_FACEBOOK_URL } from '@/frontend/community-links';
import { CreateAdButton } from './create-ad-button';
import { PlacementPreviews } from './placement-previews';
import styles from './advertise.module.css';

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
        <h1>Advertise on Hodivo</h1>
        <p>See how your ad could appear across Hodivo.</p>
        <p>
          Promote a course, coaching service, or study resource to people
          preparing for government exams. Prepare an image or ad text, the page
          you want readers to visit, and a campaign budget.
        </p>
        <p>
          Apply to run a paid campaign. Send your ad, destination link, and
          proposed budget to{' '}
          <a href="mailto:ads@alerts.hodivo.app">ads@alerts.hodivo.app</a> or
          message <a href={HODIVO_FACEBOOK_URL}>Hodivo on Facebook</a>. We’ll
          review your request and confirm pricing and placement before payment.
        </p>
        <p>
          <Link href="/privacy">Privacy policy</Link>
          {' · '}
          <Link href="/terms#advertising">Advertising terms</Link>
        </p>
        <CreateAdButton />
      </header>

      <PlacementPreviews />
    </div>
  );
}

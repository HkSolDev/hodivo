import React from 'react';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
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
        <div className={styles.intro}>
          <h1>Advertise on Hodivo</h1>
          <p>See how your ad could appear across Hodivo.</p>
        </div>
        <CreateAdButton />
      </header>

      <PlacementPreviews />
    </div>
  );
}

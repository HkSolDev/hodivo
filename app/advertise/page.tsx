import React from 'react';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { CreateAdButton } from './create-ad-button';
import { PlacementPreviews } from './placement-previews';
import styles from './advertise.module.css';

export const metadata = publicPageMetadata({
  title: 'Advertise on Hodivo',
  description:
    'Preview ads in exam results, on job detail pages, and below the Papers catalogue.',
  pathname: '/advertise',
  robots: { index: false, follow: true },
});

export default function AdvertisePage() {
  return (
    <div className={`${styles.page} ${styles.publicPage}`}>
      <header>
        <h1>Advertise on Hodivo</h1>
        <p>See how your ad could appear across Hodivo.</p>
        <CreateAdButton />
      </header>

      <PlacementPreviews />
    </div>
  );
}

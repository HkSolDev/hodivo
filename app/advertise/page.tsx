import React from 'react';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { CreateAdButton } from './create-ad-button';
import { PlacementPreviews } from './placement-previews';
import styles from './advertise.module.css';

export const metadata = publicPageMetadata({
  title: 'Advertise on Hodivo',
  description:
    'Promote any product, website, YouTube channel, app, coaching, or service on Hodivo from ₹1. Goes live right after payment — pause anytime.',
  pathname: '/advertise',
  robots: { index: true, follow: true },
});

export default function AdvertisePage() {
  return (
    <div className={`${styles.page} ${styles.publicPage}`}>
      <header>
        <div className={styles.intro}>
          <h1>Advertise on Hodivo</h1>
          <p>
            Promote your product, website, YouTube channel, app, coaching, or
            service from ₹1. Goes live right after payment — pause anytime.
          </p>
        </div>
        <CreateAdButton />
      </header>

      <PlacementPreviews />
    </div>
  );
}

'use client';

import React, { useEffect, useRef } from 'react';
import Script from 'next/script';
import {
  AdvertisePlacementPromo,
  type AdvertisePlacement,
} from './advertise-placement-link';
import { ADSENSE_PUBLISHER_ID } from './adsense';
import styles from './adsense-display-ad.module.css';

export function AdSenseDisplayAd({
  slotId,
  placement,
}: {
  slotId: string;
  placement?: AdvertisePlacement;
}) {
  const requested = useRef(false);
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    const adWindow: Window & { adsbygoogle?: Record<string, never>[] } = window;
    (adWindow.adsbygoogle ??= []).push({});
  }, []);

  return (
    <>
      <Script
        id="hodivo-adsense"
        src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_PUBLISHER_ID}`}
        crossOrigin="anonymous"
        strategy="afterInteractive"
      />
      <ins
        className={`adsbygoogle ${styles.slot}`}
        style={{ display: 'block', minWidth: 0 }}
        data-ad-client={ADSENSE_PUBLISHER_ID}
        data-ad-slot={slotId}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
      <AdvertisePlacementPromo
        className={styles.fallback}
        placement={placement}
      />
    </>
  );
}

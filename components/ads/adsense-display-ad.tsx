'use client';

import React, { useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import {
  AdvertisePlacementPromo,
  type AdvertisePlacement,
} from './advertise-placement-link';
import { ADSENSE_PUBLISHER_ID } from './adsense';
import styles from './adsense-display-ad.module.css';

const AD_PROMO_TIMEOUT_MS = 1_000;

export function AdSenseDisplayAd({
  slotId,
  placement,
}: {
  slotId: string;
  placement?: AdvertisePlacement;
}) {
  const requested = useRef(false);
  const [waitExpired, setWaitExpired] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(
      () => setWaitExpired(true),
      AD_PROMO_TIMEOUT_MS,
    );
    return () => window.clearTimeout(timeout);
  }, []);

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
        data-ad-wait-expired={waitExpired ? '' : undefined}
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

'use client';

import Script from 'next/script';
import { useEffect, useState } from 'react';
import { ADSENSE_PUBLISHER_ID, isAdSenseServingEnabled } from './adsense';

// Google asks for this on every page, not only those with an ad unit.
export function AdSenseScript() {
  const [live, setLive] = useState(false);
  useEffect(
    () => setLive(isAdSenseServingEnabled(window.location.hostname)),
    [],
  );
  return live ? (
    <Script
      id="hodivo-adsense"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_PUBLISHER_ID}`}
      crossOrigin="anonymous"
      strategy="afterInteractive"
    />
  ) : null;
}

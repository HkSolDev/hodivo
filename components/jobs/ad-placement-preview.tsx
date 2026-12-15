'use client';

import React, { useSyncExternalStore } from 'react';
import styles from './job-detail-content.module.css';

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isLocalAdPreviewEnabled({
  nodeEnv = process.env.NODE_ENV,
  hostname,
  search,
}: {
  nodeEnv?: string;
  hostname?: string;
  search?: string;
}): boolean {
  if (nodeEnv === 'production') return false;
  if (!hostname || !LOCALHOST_HOSTNAMES.has(hostname.toLowerCase())) {
    return false;
  }
  return new URLSearchParams(search ?? '').get('previewAd') === '1';
}

function subscribeToLocation(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
}

function getClientSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  return isLocalAdPreviewEnabled({
    hostname: window.location.hostname,
    search: window.location.search,
  });
}

function getServerSnapshot(): boolean {
  return false;
}

export function AdPlacementPreviewBox() {
  return (
    <aside
      id="ad-placement-preview"
      className={styles.adPreview}
      aria-label="Advertisement"
      data-ad-preview="true"
    >
      <p className={styles.adPreviewLabel}>Advertisement</p>
      <div className={styles.adPreviewBody}>
        <p className={styles.adPreviewTitle}>Ad placement preview</p>
        <p className={styles.adPreviewNote}>
          Static local placeholder · Responsive unit slot
        </p>
      </div>
    </aside>
  );
}

export function AdPlacementPreview() {
  const enabled = useSyncExternalStore(
    subscribeToLocation,
    getClientSnapshot,
    getServerSnapshot,
  );
  if (!enabled) return null;
  return <AdPlacementPreviewBox />;
}

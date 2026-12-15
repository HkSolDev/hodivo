'use client';

import React, { useSyncExternalStore } from 'react';
import styles from './job-detail-content.module.css';

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const DESKTOP_SIDEBAR_QUERY = '(min-width: 1050px)';

export type AdPreviewPlacement = 'sidebar' | 'inline' | 'bottom';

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

export function shouldRenderAdPreviewSlot({
  placement,
  isDesktop,
  hasQuickFacts,
}: {
  placement: AdPreviewPlacement;
  isDesktop: boolean;
  hasQuickFacts: boolean;
}): boolean {
  if (placement === 'bottom') {
    return true;
  }
  if (placement === 'sidebar') {
    return isDesktop && hasQuickFacts;
  }
  return !isDesktop || !hasQuickFacts;
}

function subscribeToPreviewEnvironment(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('popstate', onChange);
  const media =
    typeof window.matchMedia === 'function'
      ? window.matchMedia(DESKTOP_SIDEBAR_QUERY)
      : null;
  media?.addEventListener('change', onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    media?.removeEventListener('change', onChange);
  };
}

function getPreviewSnapshot(
  placement: AdPreviewPlacement,
  hasQuickFacts: boolean,
): boolean {
  if (typeof window === 'undefined') return false;
  if (
    !isLocalAdPreviewEnabled({
      hostname: window.location.hostname,
      search: window.location.search,
    })
  ) {
    return false;
  }
  const isDesktop =
    typeof window.matchMedia === 'function'
      ? window.matchMedia(DESKTOP_SIDEBAR_QUERY).matches
      : false;
  return shouldRenderAdPreviewSlot({ placement, isDesktop, hasQuickFacts });
}

function getServerSnapshot(): boolean {
  return false;
}

function placementDescription(
  placement: AdPreviewPlacement,
  hasExamPrep: boolean,
): string {
  if (placement === 'sidebar') {
    return 'Sidebar slot · 300×250 desktop unit';
  }
  if (placement === 'bottom') {
    return hasExamPrep
      ? 'Bottom strip · Horizontal unit (~100 px)'
      : 'Bottom strip (~100 px) · Short page candidate to skip';
  }
  return 'Inline strip · Horizontal unit (~100 px) with safe tap margin';
}

export function AdPlacementPreviewBox({
  placement,
  hasExamPrep = true,
}: {
  placement: AdPreviewPlacement;
  hasExamPrep?: boolean;
}) {
  return (
    <aside
      id={`ad-placement-preview-${placement}`}
      className={styles.adPreviewFrame}
      aria-label="Advertisement"
      data-ad-preview="true"
      data-ad-placement={placement}
    >
      <p className={styles.adPreviewLabel}>Advertisement</p>
      <div className={styles.adPreviewSlot}>
        <p className={styles.adPreviewTitle}>Ad placement preview</p>
        <p className={styles.adPreviewNote}>
          {placementDescription(placement, hasExamPrep)}
        </p>
      </div>
    </aside>
  );
}

export function AdPlacementPreview({
  placement,
  hasQuickFacts,
  hasExamPrep = true,
}: {
  placement: AdPreviewPlacement;
  hasQuickFacts: boolean;
  hasExamPrep?: boolean;
}) {
  const enabled = useSyncExternalStore(
    subscribeToPreviewEnvironment,
    () => getPreviewSnapshot(placement, hasQuickFacts),
    getServerSnapshot,
  );
  if (!enabled) return null;
  return (
    <AdPlacementPreviewBox placement={placement} hasExamPrep={hasExamPrep} />
  );
}

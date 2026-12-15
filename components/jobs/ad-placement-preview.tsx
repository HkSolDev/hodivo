'use client';

import React, { useSyncExternalStore } from 'react';
import homeStyles from './home-overview.module.css';
import styles from './job-detail-content.module.css';

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const DESKTOP_SIDEBAR_QUERY = '(min-width: 1050px)';

export type AdPreviewPlacement = 'sidebar' | 'inline' | 'bottom';
export type HomeFeedColumnType = 'job' | 'result' | 'admit-card';

const MAX_HOME_FEED_ADS_PER_COLUMN = 3;
const MAX_EXAM_UPDATES_ADS = 3;

export function planExamUpdatesAdPreview(itemCount: number): {
  adIndices: Set<number>;
  showPreFooter: boolean;
} {
  const adIndices = new Set<number>();
  if (itemCount < 6) {
    return { adIndices, showPreFooter: false };
  }
  let lastAdIdx = -1;
  for (
    let idx = 10;
    idx < itemCount && adIndices.size < MAX_EXAM_UPDATES_ADS;
    idx += 7
  ) {
    adIndices.add(idx);
    lastAdIdx = idx;
  }
  const showPreFooter = lastAdIdx === -1 || itemCount - 1 - lastAdIdx >= 4;
  return { adIndices, showPreFooter };
}

export function planHomeFeedAdPreview(
  itemCount: number,
  pageType: HomeFeedColumnType,
): {
  communityIndex: number | null;
  adIndices: Set<number>;
  affiliateIndices: Set<number>;
} {
  const adIndices = new Set<number>();
  const affiliateIndices = new Set<number>();
  const communityIndex = pageType === 'admit-card' && itemCount > 3 ? 3 : null;

  if (itemCount < 6) {
    return { communityIndex, adIndices, affiliateIndices };
  }

  const firstAd = pageType === 'job' ? 3 : pageType === 'result' ? 8 : 14;
  const firstAffiliate = pageType === 'result' ? 3 : 8;

  for (
    let idx = firstAd;
    idx < itemCount && adIndices.size < MAX_HOME_FEED_ADS_PER_COLUMN;
    idx += idx === 3 ? 11 : 12
  ) {
    adIndices.add(idx);
  }

  for (let idx = firstAffiliate; idx < itemCount; idx += idx === 3 ? 11 : 12) {
    if (!adIndices.has(idx) && idx !== communityIndex) {
      affiliateIndices.add(idx);
    }
  }

  return { communityIndex, adIndices, affiliateIndices };
}

export function useLocalAdPreview(): boolean {
  return useSyncExternalStore(
    subscribeToPreviewEnvironment,
    () =>
      typeof window !== 'undefined' &&
      isLocalAdPreviewEnabled({
        hostname: window.location.hostname,
        search: window.location.search,
      }),
    getServerSnapshot,
  );
}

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

export function HomeBottomAdPreview() {
  const enabled = useLocalAdPreview();
  if (!enabled) return null;
  return (
    <aside
      id="ad-placement-preview-home-bottom"
      className={homeStyles.homeBottomAdFrame}
      aria-label="Advertisement"
      data-ad-preview="true"
      data-ad-placement="home-bottom"
    >
      <p className={homeStyles.feedAdLabel}>Advertisement</p>
      <div className={homeStyles.feedAdSlot}>
        <p className={homeStyles.feedAdTitle}>Ad placement preview</p>
        <p className={homeStyles.feedAdNote}>
          Pre-footer banner · Horizontal unit (728×90 desktop / 320×100 mobile)
        </p>
      </div>
    </aside>
  );
}

export function ExamUpdatesAdPreview({
  variant,
}: {
  variant: 'feed' | 'bottom';
}) {
  const enabled = useLocalAdPreview();
  if (!enabled) return null;
  const content = (
    <aside
      className={
        variant === 'bottom'
          ? homeStyles.homeBottomAdFrame
          : homeStyles.feedAdFrame
      }
      aria-label="Advertisement"
    >
      <p className={homeStyles.feedAdLabel}>Advertisement</p>
      <div className={homeStyles.feedAdSlot}>
        <p className={homeStyles.feedAdTitle}>Ad placement preview</p>
        <p className={homeStyles.feedAdNote}>
          {variant === 'bottom'
            ? 'Pre-footer banner · Horizontal unit (~96 px)'
            : 'In-feed strip (~96 px) · Padded safe tap row'}
        </p>
      </div>
    </aside>
  );
  if (variant === 'feed') {
    return (
      <li data-ad-preview="true" data-ad-placement="exam-updates-feed">
        {content}
      </li>
    );
  }
  return (
    <div data-ad-preview="true" data-ad-placement="exam-updates-bottom">
      {content}
    </div>
  );
}

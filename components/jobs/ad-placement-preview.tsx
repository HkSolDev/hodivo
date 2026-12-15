'use client';

import React, { useSyncExternalStore } from 'react';
import {
  isLocalAdPreviewEnabled,
  planExamUpdatesAdPreview,
  planHomeFeedAdPreview,
  shouldRenderAdPreviewSlot,
  type AdPreviewPlacement,
  type HomeFeedColumnType,
} from './ad-placement-preview-plan';
import homeStyles from './home-overview.module.css';
import styles from './job-detail-content.module.css';

export {
  isLocalAdPreviewEnabled,
  planExamUpdatesAdPreview,
  planHomeFeedAdPreview,
  shouldRenderAdPreviewSlot,
  type AdPreviewPlacement,
  type HomeFeedColumnType,
};

const DESKTOP_SIDEBAR_QUERY = '(min-width: 1050px)';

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

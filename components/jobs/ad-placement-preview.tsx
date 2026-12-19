'use client';

import React, { useSyncExternalStore } from 'react';
import { AdSenseDisplayAd } from '../ads/adsense-display-ad';
import { isAdSenseServingEnabled } from '../ads/adsense';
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

function getDetailAdSnapshot(
  placement: AdPreviewPlacement,
  hasQuickFacts: boolean,
  slotId?: string,
): 'preview' | 'live' | false {
  if (typeof window === 'undefined') return false;
  const { hostname, search } = window.location;
  const isDesktop =
    typeof window.matchMedia === 'function'
      ? window.matchMedia(DESKTOP_SIDEBAR_QUERY).matches
      : false;
  if (!shouldRenderAdPreviewSlot({ placement, isDesktop, hasQuickFacts })) {
    return false;
  }
  if (isLocalAdPreviewEnabled({ hostname, search })) return 'preview';
  return slotId && isAdSenseServingEnabled(hostname) ? 'live' : false;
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
  slotId,
}: {
  placement: AdPreviewPlacement;
  hasExamPrep?: boolean;
  slotId?: string;
}) {
  return (
    <aside
      id={slotId ? undefined : `ad-placement-preview-${placement}`}
      className={styles.adPreviewFrame}
      aria-label="Advertisement"
      data-ad-preview={slotId ? undefined : 'true'}
      data-ad-placement={placement}
    >
      <p className={styles.adPreviewLabel}>Advertisement</p>
      {slotId ? (
        <AdSenseDisplayAd slotId={slotId} />
      ) : (
        <div className={styles.adPreviewSlot}>
          <p className={styles.adPreviewTitle}>Ad placement preview</p>
          <p className={styles.adPreviewNote}>
            {placementDescription(placement, hasExamPrep)}
          </p>
        </div>
      )}
    </aside>
  );
}

export function AdPlacementPreview({
  placement,
  hasQuickFacts,
  hasExamPrep = true,
  slotId,
}: {
  placement: AdPreviewPlacement;
  hasQuickFacts: boolean;
  hasExamPrep?: boolean;
  slotId?: string;
}) {
  const mode = useSyncExternalStore(
    subscribeToPreviewEnvironment,
    () => getDetailAdSnapshot(placement, hasQuickFacts, slotId),
    getServerSnapshot,
  );
  if (!mode) return null;
  return (
    <AdPlacementPreviewBox
      placement={placement}
      hasExamPrep={hasExamPrep}
      slotId={mode === 'live' ? slotId : undefined}
    />
  );
}

export function HomeBottomAd() {
  return <DisplayAdPlacement placement="home-bottom" slotId="1717629396" />;
}

export function DisplayAdPlacement({
  placement,
  slotId,
}: {
  placement:
    | 'home-bottom'
    | 'open-jobs-feed'
    | 'closed-jobs-feed'
    | 'exam-updates-feed'
    | 'result-detail'
    | 'admit-card-detail'
    | 'paper-hub-feed'
    | 'paper-catalogue'
    | 'paper-detail'
    | 'mock-test-feed'
    | 'prepare-file-bottom';
  slotId: string;
}) {
  const preview = useLocalAdPreview();
  const live = useSyncExternalStore(
    subscribeToPreviewEnvironment,
    () =>
      typeof window !== 'undefined' &&
      isAdSenseServingEnabled(window.location.hostname),
    getServerSnapshot,
  );
  if (!preview && !live) return null;
  const listFeed =
    placement === 'exam-updates-feed' || placement === 'paper-hub-feed';
  const Placement = listFeed ? 'li' : 'aside';
  return (
    <Placement
      id={
        preview && placement === 'home-bottom'
          ? 'ad-placement-preview-home-bottom'
          : undefined
      }
      className={
        listFeed ? homeStyles.feedAdFrame : homeStyles.homeBottomAdFrame
      }
      aria-label="Advertisement"
      data-ad-preview={preview ? 'true' : undefined}
      data-ad-placement={placement}
      style={
        placement === 'open-jobs-feed' || placement === 'closed-jobs-feed'
          ? { gridColumn: '1 / -1' }
          : undefined
      }
    >
      <p className={homeStyles.feedAdLabel}>Advertisement</p>
      {preview ? (
        <div className={homeStyles.feedAdSlot}>
          <p className={homeStyles.feedAdTitle}>Ad placement preview</p>
          <p className={homeStyles.feedAdNote}>
            {placement === 'home-bottom' ||
            placement === 'prepare-file-bottom' ||
            placement === 'paper-catalogue'
              ? 'Pre-footer responsive display unit'
              : placement === 'result-detail' ||
                  placement === 'admit-card-detail' ||
                  placement === 'paper-detail'
                ? 'In-content responsive display unit'
                : 'In-feed responsive display unit'}
          </p>
        </div>
      ) : (
        <AdSenseDisplayAd slotId={slotId} />
      )}
    </Placement>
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

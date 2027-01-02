'use client';

import React, { useSyncExternalStore } from 'react';
import {
  hodivoDirectSize,
  isHodivoDirectPlacement,
} from '../../lib/advertise/ad-placements';
import { AdSenseDisplayAd } from '../ads/adsense-display-ad';
import { AdvertisePlacementPromo } from '../ads/advertise-placement-link';
import { HodivoDirectAd } from '../ads/hodivo-direct-ad';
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
  hodivoDirectSize,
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

export function getDetailAdSnapshot(
  placement: AdPreviewPlacement,
  hasQuickFacts: boolean,
  slotId?: string,
  hodivoOnly = false,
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
  return (slotId || hodivoOnly || placement === 'bottom') &&
    isAdSenseServingEnabled(hostname)
    ? 'live'
    : false;
}

function getServerSnapshot(): false {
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

export function adNetworkMeta(isDirect: boolean): {
  network: 'hodivo' | 'google';
  label: 'Sponsored' | 'Advertisement';
} {
  return isDirect
    ? { network: 'hodivo', label: 'Sponsored' }
    : { network: 'google', label: 'Advertisement' };
}

export function AdPlacementPreviewBox({
  placement,
  slotId,
  googlePreview = false,
}: {
  placement: AdPreviewPlacement;
  slotId?: string;
  googlePreview?: boolean;
}) {
  const isGoogle = Boolean(slotId || googlePreview);
  const { network, label } = adNetworkMeta(!isGoogle);
  return (
    <aside
      id={slotId ? undefined : `ad-placement-preview-${placement}`}
      className={styles.adPreviewFrame}
      aria-label={label}
      data-ad-network={network}
      data-ad-preview={slotId ? undefined : 'true'}
      data-ad-placement={placement}
      data-ad-size={!isGoogle ? hodivoDirectSize(placement) : undefined}
    >
      <p className={styles.adPreviewLabel}>{label}</p>
      {slotId ? (
        <AdSenseDisplayAd slotId={slotId} />
      ) : googlePreview ? (
        <GoogleAdSlotPreview />
      ) : (
        <HodivoDirectAd
          placement={placement}
          size={hodivoDirectSize(placement)}
          fallback={
            <AdvertisePlacementPromo
              placement={placement}
              className={styles.adPreviewSlot}
              titleClassName={styles.adPreviewTitle}
              detailClassName={styles.adPreviewNote}
            />
          }
        />
      )}
    </aside>
  );
}

export function AdPlacementPreview({
  placement,
  hasQuickFacts,
  slotId,
  hodivoOnly,
}: {
  placement: AdPreviewPlacement;
  hasQuickFacts: boolean;
  slotId?: string;
  /** Goes live without a Google ad ID, showing Hodivo ads only. */
  hodivoOnly?: boolean;
}) {
  const mode = useSyncExternalStore(
    subscribeToPreviewEnvironment,
    () => getDetailAdSnapshot(placement, hasQuickFacts, slotId, hodivoOnly),
    getServerSnapshot,
  );
  if (!mode) return null;
  return (
    <AdPlacementPreviewBox
      placement={placement}
      slotId={mode === 'live' ? slotId : undefined}
      googlePreview={mode === 'preview' && Boolean(slotId)}
    />
  );
}

export function HomeBottomAd() {
  return <DisplayAdPlacement placement="home-bottom" slotId="1717629396" />;
}

export function DisplayAdPlacement({
  placement,
  slotId,
  houseAd = false,
}: {
  placement:
    | 'home-bottom'
    | 'open-jobs-feed'
    | 'closed-jobs-feed'
    | 'corporate-jobs-feed'
    | 'exam-updates-feed'
    | 'result-detail'
    | 'admit-card-detail'
    | 'exam-update-detail-promo'
    | 'paper-hub-feed'
    | 'paper-hub-promo'
    | 'paper-catalogue'
    | 'paper-catalogue-promo'
    | 'paper-detail'
    | 'paper-detail-promo'
    | 'mock-test-feed'
    | 'mock-test-promo'
    | 'prepare-file-bottom';
  slotId?: string;
  houseAd?: boolean;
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
  const wide =
    placement === 'home-bottom' ||
    placement === 'exam-update-detail-promo' ||
    placement === 'paper-detail-promo' ||
    placement === 'prepare-file-bottom' ||
    placement === 'paper-catalogue' ||
    placement === 'paper-catalogue-promo' ||
    placement === 'paper-hub-promo' ||
    placement === 'mock-test-promo';
  // Corporate has no assigned Google unit yet. Only preview those positions locally.
  if (placement === 'corporate-jobs-feed' && !houseAd && !preview) return null;
  const isDirect = houseAd || (!slotId && placement !== 'corporate-jobs-feed');
  const { network, label } = adNetworkMeta(isDirect);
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
      aria-label={label}
      data-ad-network={network}
      data-ad-preview={preview ? 'true' : undefined}
      data-ad-placement={placement}
      data-ad-size={isDirect ? hodivoDirectSize(placement) : undefined}
      style={
        placement === 'open-jobs-feed' || placement === 'closed-jobs-feed'
          ? { gridColumn: '1 / -1' }
          : undefined
      }
    >
      <p className={homeStyles.feedAdLabel}>{label}</p>
      {/* Strict AdSense separation: only dedicated Hodivo Direct slots mount HodivoDirectAd. */}
      {isDirect ? (
        isHodivoDirectPlacement(placement) ? (
          <HodivoDirectAd
            placement={placement}
            size={hodivoDirectSize(placement)}
            fallback={<FeedPlacementPromo wide={wide} />}
          />
        ) : (
          <FeedPlacementPromo wide={wide} />
        )
      ) : preview || !slotId ? (
        <GoogleAdSlotPreview />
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
      <FeedPlacementPromo wide={variant === 'bottom'} />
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

export function GoogleAdSlotPreview() {
  return <div className={homeStyles.feedAdSlot}>Google ad placement</div>;
}

export function FeedPlacementPromo({ wide = false }: { wide?: boolean }) {
  return (
    <AdvertisePlacementPromo
      placement={wide ? 'bottom' : 'inline'}
      className={homeStyles.feedAdSlot}
      titleClassName={homeStyles.feedAdTitle}
      detailClassName={homeStyles.feedAdNote}
    />
  );
}

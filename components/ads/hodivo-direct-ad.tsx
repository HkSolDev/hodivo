'use client';

import React, {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import type { HodivoDirectPlacement } from '../../lib/advertise/ad-placements';
import type { AdSizeId } from '../../lib/advertise/ad-sizes';
import { createAdViewQueue } from './ad-view-queue';
import styles from './hodivo-direct-ad.module.css';

export type HodivoDirectDelivery = {
  deliveryId: string;
  imageUrl: string | null;
  headline: string;
  description?: string;
  businessName?: string;
  destinationHostname?: string;
};

// Shared page-level queue batches visible direct-ad views into /api/ad-delivery/views
// and flushes on tab hide/page unload so rapid scrolling does not drop or duplicate bills.
const views = createAdViewQueue(async (ids, background) => {
  const res = await fetch('/api/ad-delivery/views', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
    keepalive: background,
  });
  if (!res.ok) throw new Error('Could not report ad views.');
  const data: { results: Array<{ id: string; status: string }> } =
    await res.json();
  return data.results
    .filter(({ status }) =>
      ['counted', 'duplicate', 'rejected'].includes(status),
    )
    .map(({ id }) => id);
});

let flushBound = false;
function enqueueView(id: string) {
  if (!flushBound) {
    flushBound = true;
    const flush = () => void views.flushInBackground();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    window.addEventListener('pagehide', flush);
  }
  views.enqueue(id);
}

// Counts a qualified view only after >=50% of the ad stays visible for 1s in an active tab.
function reportWhenVisible(el: HTMLElement, deliveryId: string) {
  if (typeof IntersectionObserver === 'undefined') return;
  let visible = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => (clearTimeout(timer), (timer = undefined));
  const update = () => {
    if (!visible || document.visibilityState !== 'visible') return clear();
    timer ??= setTimeout(() => {
      if (document.visibilityState === 'visible') enqueueView(deliveryId);
      stop();
    }, 1000);
  };
  const io = new IntersectionObserver(
    ([entry]) => {
      visible = Boolean(
        entry?.isIntersecting && entry.intersectionRatio >= 0.5,
      );
      update();
    },
    { threshold: 0.5 },
  );
  const stop = () => {
    clear();
    io.disconnect();
    document.removeEventListener('visibilitychange', update);
  };
  document.addEventListener('visibilitychange', update);
  io.observe(el);
  return stop;
}

// Validates minimal placement payload shape before rendering untrusted API JSON.
const isDelivery = (v: unknown): v is HodivoDirectDelivery =>
  Boolean(
    v &&
    typeof v === 'object' &&
    typeof (v as Record<string, unknown>).deliveryId === 'string' &&
    typeof (v as Record<string, unknown>).headline === 'string',
  );

// Pure presentational card for all 3 Hodivo Direct sizes (tall/compact/wide);
// exported separately so SSR tests can verify escaping and layout without fetching.
export function HodivoDirectAdCard({
  delivery,
  size,
  onImageLoad,
  formRef,
  preview = false,
}: {
  delivery: HodivoDirectDelivery;
  size: AdSizeId;
  onImageLoad?: () => void;
  formRef?: Ref<HTMLFormElement>;
  /** The advertiser's preview: same card, but it can never submit or count a click. */
  preview?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(
    delivery.imageUrl && failedSrc !== delivery.imageUrl,
  );
  const cls = [styles.card, styles[size], !showImage && styles.textOnly]
    .filter(Boolean)
    .join(' ');
  // A compact card with no picture has room for the description, and needs it.
  const showDescription = size !== 'compact' || !showImage;
  const layout = (
    <div className={styles.layout}>
      {showImage && delivery.imageUrl && (
        <div className={styles.media}>
          <img
            className={styles.backdrop}
            src={delivery.imageUrl}
            alt=""
            aria-hidden="true"
          />
          <img
            className={styles.image}
            src={delivery.imageUrl}
            alt={delivery.businessName || delivery.headline}
            onLoad={onImageLoad}
            // Also unblock viewability on image error so text fallback can still render cleanly.
            onError={() => (setFailedSrc(delivery.imageUrl), onImageLoad?.())}
          />
        </div>
      )}
      <div className={styles.content}>
        <div className={styles.body}>
          <p className={styles.headline}>{delivery.headline}</p>
          {showDescription && delivery.description && (
            <p className={styles.description}>{delivery.description}</p>
          )}
          <p className={styles.meta}>
            {delivery.businessName && <span>{delivery.businessName}</span>}
            {delivery.destinationHostname && (
              <span>{delivery.destinationHostname}</span>
            )}
          </p>
        </div>
        {/* Only the button is clickable: a click costs the advertiser money. */}
        <button
          className={`button button-primary button-auto ${styles.cta}`}
          type={preview ? 'button' : 'submit'}
          disabled={preview}
          aria-label={`Learn more: ${delivery.headline}`}
        >
          Learn more
        </button>
      </div>
    </div>
  );
  // The preview sits inside the ad editor, so it must not be a form.
  if (preview) {
    return (
      <div className={cls} data-ad-size={size}>
        {layout}
      </div>
    );
  }
  return (
    <form
      ref={formRef}
      className={cls}
      action="/api/ad-delivery/click"
      method="post"
      data-ad-size={size}
    >
      <input type="hidden" name="deliveryId" value={delivery.deliveryId} />
      {layout}
    </form>
  );
}

// A campaign fills one slot per page: every extra slot would be another billable
// view. Keyed by what the visitor sees, so the response needs no campaign id.
const shownAds = new Set<string>();

// Never released while on the page: a slot that reloads would bill it again.
/** False when the ad has already had its slot on this page. */
export function claimAd(delivery: HodivoDirectDelivery) {
  const key = JSON.stringify([
    delivery.headline,
    delivery.businessName,
    delivery.destinationHostname,
  ]);
  if (shownAds.has(key)) return false;
  shownAds.add(key);
  return true;
}

let pageSeed = { path: '', value: 0 };
let nextSlot = 0;

// Fetches a direct-ad placement from the server kill-switch endpoint (no NEXT_PUBLIC_* flag).
// Falls back to the house promo on 204/error so disabling HODIVO_DIRECT_ADS_ENABLED needs no rebuild.
export function HodivoDirectAd({
  placement,
  size,
  contextText,
  gridSlot,
  fallback,
}: {
  placement: HodivoDirectPlacement;
  size: AdSizeId;
  contextText?: string;
  /** Position in a multi-column feed. Other slots are numbered as they appear. */
  gridSlot?: { row: number; column: number };
  fallback: ReactNode;
}) {
  const [delivery, setDelivery] = useState<HodivoDirectDelivery>();
  const [loadedImage, setLoadedImage] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  const mountSlot = useRef<number>(undefined);
  const row = gridSlot?.row;
  const column = gridSlot?.column;

  useEffect(() => {
    const path = window.location.pathname;
    if (pageSeed.path !== path) {
      pageSeed = { path, value: Math.floor(Math.random() * 1_000_000_000) };
      nextSlot = 0;
      shownAds.clear();
    }
    if (column === undefined) mountSlot.current ??= nextSlot++;
    const rotation = {
      seed: pageSeed.value,
      row: row ?? 0,
      column: column ?? mountSlot.current ?? 0,
    };
    const ac = new AbortController();
    const body = {
      placement,
      rotation,
      ...(contextText ? { contextText: contextText.slice(0, 200) } : {}),
    };
    void fetch('/api/ad-delivery/placements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ac.signal,
    })
      .then(async (r) => {
        if (r.status !== 200) return;
        const json: unknown = await r.json();
        if (ac.signal.aborted || !isDelivery(json)) return;
        if (claimAd(json)) setDelivery(json);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [placement, contextText, row, column]);

  useEffect(() => {
    if (
      !delivery ||
      !form.current ||
      (delivery.imageUrl && loadedImage !== delivery.deliveryId)
    )
      return;
    return reportWhenVisible(form.current, delivery.deliveryId);
  }, [delivery, loadedImage]);

  if (!delivery) return fallback;
  return (
    <HodivoDirectAdCard
      delivery={delivery}
      size={size}
      formRef={form}
      onImageLoad={() => setLoadedImage(delivery.deliveryId)}
    />
  );
}

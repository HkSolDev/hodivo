'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createAdViewQueue } from './ad-view-queue';

type Placement = 'home-job' | 'home-result' | 'home-admit-card' | 'home-bottom';
type Delivery = {
  deliveryId: string;
  imageUrl: string | null;
  headline: string;
  description?: string;
  businessName?: string;
};

const views = createAdViewQueue(async (ids, background) => {
  const response = await fetch('/api/ad-delivery/views', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
    keepalive: background,
  });
  if (!response.ok) throw new Error('Could not report ad views.');
  const payload: {
    results: Array<{ id: string; status: string }>;
  } = await response.json();
  return payload.results
    .filter(({ status }) =>
      ['counted', 'duplicate', 'rejected'].includes(status),
    )
    .map(({ id }) => id);
});

let pageFlushRegistered = false;
function enqueueVisibleDelivery(deliveryId: string) {
  if (!pageFlushRegistered) {
    pageFlushRegistered = true;
    const flush = () => void views.flushInBackground();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    window.addEventListener('pagehide', flush);
  }
  views.enqueue(deliveryId);
}

function reportWhenVisible(form: HTMLElement, deliveryId: string) {
  if (typeof IntersectionObserver === 'undefined') return;
  let halfVisible = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function clearTimer() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  function update() {
    if (!halfVisible || document.visibilityState !== 'visible') {
      clearTimer();
      return;
    }
    timer ??= setTimeout(() => {
      if (document.visibilityState === 'visible')
        enqueueVisibleDelivery(deliveryId);
      stop();
    }, 1000);
  }
  const observer = new IntersectionObserver(
    ([entry]) => {
      halfVisible = Boolean(
        entry?.isIntersecting && entry.intersectionRatio >= 0.5,
      );
      update();
    },
    { threshold: 0.5 },
  );
  function stop() {
    clearTimer();
    observer.disconnect();
    document.removeEventListener('visibilitychange', update);
  }
  document.addEventListener('visibilitychange', update);
  observer.observe(form);
  return stop;
}

export function HodivoPilotAd({
  placement,
  fallback,
}: {
  placement: Placement;
  fallback: ReactNode;
}) {
  const [delivery, setDelivery] = useState<Delivery>();
  const [loadedImage, setLoadedImage] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  const enabled =
    process.env.NODE_ENV === 'development' &&
    process.env.NEXT_PUBLIC_HODIVO_AD_DELIVERY_PILOT === '1';

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetch('/api/ad-delivery/placements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ placement }),
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status !== 200) return;
        const creative: Delivery = await response.json();
        if (!controller.signal.aborted) setDelivery(creative);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [enabled, placement]);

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
    <form ref={form} action="/api/ad-delivery/click" method="post">
      <input type="hidden" name="deliveryId" value={delivery.deliveryId} />
      {delivery.imageUrl && (
        <img
          alt=""
          src={delivery.imageUrl}
          onLoad={() => setLoadedImage(delivery.deliveryId)}
          style={{ maxWidth: '100%', height: 'auto' }}
        />
      )}
      {delivery.businessName && <p>{delivery.businessName}</p>}
      <p>{delivery.headline}</p>
      {delivery.description && <p>{delivery.description}</p>}
      <button className="button" type="submit">
        Visit advertiser
      </button>
    </form>
  );
}

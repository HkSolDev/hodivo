'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isLiveSite } from '../layout/live-site';
import {
  readAnalyticsConsent,
  saveAnalyticsConsent,
  subscribeAnalyticsConsent,
  type AnalyticsConsent,
} from './analytics-consent';
import { isMeasuredPath } from './analytics-page';
import {
  clearAnalyticsCookies,
  pauseAnalytics,
  trackPageView,
} from './google-analytics';
import styles from './analytics-notice.module.css';

function useAnalyticsConsent(): AnalyticsConsent | 'unavailable' {
  return useSyncExternalStore(
    subscribeAnalyticsConsent,
    () =>
      isLiveSite(window.location.hostname)
        ? readAnalyticsConsent()
        : 'unavailable',
    () => 'unavailable',
  );
}

function ConsentButtons() {
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="button button-secondary"
        onClick={() => saveAnalyticsConsent('denied')}
      >
        Decline
      </button>
      <button
        type="button"
        className="button button-secondary"
        onClick={() => saveAnalyticsConsent('granted')}
      >
        Accept
      </button>
    </div>
  );
}

export function AnalyticsNotice() {
  const consent = useAnalyticsConsent();
  const pathname = usePathname();

  useEffect(() => {
    if (consent === 'unavailable') return;
    if (consent === 'granted' && isMeasuredPath(pathname)) {
      trackPageView(pathname);
      return;
    }
    pauseAnalytics();
    if (consent === 'denied') clearAnalyticsCookies();
  }, [consent, pathname]);

  if (consent !== 'unset') return null;
  return (
    <section className={styles.notice} aria-label="Analytics cookies">
      <p className={styles.text}>
        Can Hodivo use Google Analytics cookies to see which pages people use?
        Searches and profile details are not sent.{' '}
        <Link href="/privacy#analytics" prefetch={false}>
          Privacy details
        </Link>
      </p>
      <ConsentButtons />
    </section>
  );
}

export function AnalyticsChoice() {
  const consent = useAnalyticsConsent();
  if (consent === 'unavailable') return null;

  const status = {
    granted: 'You accepted Google Analytics in this browser.',
    denied: 'Google Analytics is off in this browser.',
    unset: 'Google Analytics is off until you accept it.',
  }[consent];
  return (
    <div className={styles.choice}>
      <p role="status" className={styles.text}>
        {status}
      </p>
      <ConsentButtons />
    </div>
  );
}

'use client';

// The one quiet line under a progress bar.
import Link from 'next/link';
import { useEffect } from 'react';
import { useStoredList } from '@/components/corporate/shared/use-stored-list';
import { plural } from '@/lib/corporate/prepare';
import { refreshProgress, useDeviceImport, useProgress } from './use-progress';

export function ProgressNotice() {
  const { items, signedIn, failed, ready, retry } = useProgress();
  const device = useDeviceImport();
  const dismissed = useStoredList('hodivo_progress_hint');
  // One notice per page, so arriving on a page refreshes once.
  useEffect(refreshProgress, []);

  if (failed)
    return (
      <p className="gov-notice" role="alert">
        Not saved yet.{' '}
        <button type="button" onClick={retry}>
          Try again
        </button>
      </p>
    );
  if (device.offer > 0)
    return (
      <p className="gov-notice">
        Add {plural(device.offer, 'tick')} from this device to your account?{' '}
        <button type="button" onClick={device.accept} disabled={device.busy}>
          Add
        </button>{' '}
        <button type="button" onClick={device.decline} disabled={device.busy}>
          No
        </button>
        {device.failed && (
          <span role="alert"> That didn’t work. Try again.</span>
        )}
      </p>
    );
  if (!ready || signedIn || items.length === 0) return null;
  if (dismissed.items.length > 0)
    return (
      <p className="gov-notice">
        <Link href="/sign-in">Sign in to sync</Link>
      </p>
    );
  return (
    <p className="gov-notice">
      Saved in this browser. <Link href="/sign-in">Sign in</Link> to keep it on
      all your devices.{' '}
      <button type="button" onClick={() => dismissed.toggle('dismissed')}>
        Dismiss
      </button>
    </p>
  );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from '../shared/icons';

type Status = 'idle' | 'copied' | 'failed';

// Phones open their share sheet; elsewhere the link is copied.
export function ShareButton({ title }: { title: string }) {
  const [status, setStatus] = useState<Status>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const announce = (next: Status) => {
    setStatus(next);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      setStatus('idle');
    }, 2500);
  };

  const share = async () => {
    const url = window.location.href;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title, url });
        return;
      }
    } catch (error) {
      // Closing the share sheet is not an error.
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(url);
      announce('copied');
    } catch {
      announce('failed');
    }
  };

  const label =
    status === 'copied'
      ? 'Link copied'
      : status === 'failed'
        ? 'Could not copy'
        : 'Share';

  return (
    <>
      <button
        type="button"
        className="corp-share"
        data-copied={status === 'copied' ? 'true' : undefined}
        onClick={() => void share()}
      >
        <Icon name={status === 'copied' ? 'check' : 'share'} size={16} />
        <span>{label}</span>
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {status === 'copied'
          ? 'Link copied to clipboard.'
          : status === 'failed'
            ? 'Could not copy link.'
            : ''}
      </span>
    </>
  );
}

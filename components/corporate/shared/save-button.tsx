'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useTracking } from './tracking-provider';
import { Icon } from './icons';

export function SaveButton({ jobId, title }: { jobId: string; title: string }) {
  const { signedIn, saved, setSaved } = useTracking();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const isSaved = saved?.has(jobId) ?? false;

  if (!signedIn) {
    return (
      <Link
        href="/sign-in"
        className="corp-save"
        aria-label={`Save ${title} (sign in)`}
      >
        <Icon name="bookmark" />
        <span className="corp-action-label">Save</span>
      </Link>
    );
  }
  return (
    <button
      type="button"
      className="corp-save"
      aria-pressed={isSaved}
      aria-label={`${isSaved ? 'Remove saved' : 'Save'} ${title}`}
      disabled={!saved || busy}
      onClick={async () => {
        setBusy(true);
        setFailed(!(await setSaved(jobId, !isSaved)));
        setBusy(false);
      }}
    >
      <Icon name="bookmark" filled={isSaved} />
      <span className="corp-action-label">
        {failed ? 'Try again' : isSaved ? 'Saved' : 'Save'}
      </span>
    </button>
  );
}

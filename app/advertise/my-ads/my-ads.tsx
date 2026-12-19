'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  readAdDraftResponse,
  type AdSummary,
} from '@/lib/advertise/ad-draft-client';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { CreateAdButton } from '../create-ad-button';
import styles from '../advertise.module.css';

function AdList() {
  const [ads, setAds] = useState<AdSummary[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void fetch('/api/ad-drafts', { signal: request.signal })
      .then(readAdDraftResponse<AdSummary[]>)
      .then(setAds)
      .catch(() => {
        if (!request.signal.aborted) setFailed(true);
      });
    return () => request.abort();
  }, []);

  if (failed)
    return (
      <p role="alert">Could not load your ads. Try refreshing this page.</p>
    );
  if (!ads) return <p role="status">Loading your ads…</p>;

  const drafts = ads.filter((ad) => ad.status === 'draft');
  const submitted = ads.filter((ad) => ad.status === 'in-review');
  return (
    <>
      <header className={styles.actionRow}>
        <h1>My ads</h1>
        <Link className="button" href="/advertise/new">
          Create an ad
        </Link>
      </header>
      {drafts.length > 0 && (
        <section className={styles.adGroup} aria-labelledby="saved-drafts">
          <h2 id="saved-drafts">Pick up where you left off</h2>
          <ul className={styles.adList}>
            {drafts.map(({ draftId, headline, expiresAt }) => (
              <li key={draftId}>
                <Link
                  className={styles.adRow}
                  href={`/advertise/new?draft=${draftId}`}
                >
                  <span>
                    <strong>{headline}</strong>
                    <small>
                      Expires{' '}
                      <time dateTime={expiresAt}>
                        {new Date(expiresAt).toLocaleDateString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                        })}
                      </time>
                    </small>
                  </span>
                  <span aria-hidden="true">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {submitted.length > 0 && (
        <section className={styles.adGroup} aria-labelledby="submitted-ads">
          <h2 id="submitted-ads">Submitted ads</h2>
          <ul className={styles.adList}>
            {submitted.map(({ draftId, headline }) => (
              <li className={styles.adRow} key={draftId}>
                <strong>{headline}</strong>
                <small>In review</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {ads.length === 0 && (
        <p className="empty-panel">
          Your saved drafts and submitted ads will appear here.
        </p>
      )}
    </>
  );
}

export function MyAds() {
  const { accountName, sessionChecked, sessionVersion } = useWorkspace();
  if (!sessionChecked) return <p role="status">Checking your sign-in…</p>;
  if (accountName === null)
    return (
      <>
        <h1>My ads</h1>
        <CreateAdButton inEditor />
      </>
    );
  return <AdList key={sessionVersion} />;
}

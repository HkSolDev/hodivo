'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  readAdDraftResponse,
  type AdSummary,
} from '@/lib/advertise/ad-draft-client';
import {
  listAdCampaigns,
  type AdCampaignSummary,
} from '@/lib/advertise/ad-campaign-client';
import { useAdWallet } from '@/lib/advertise/use-ad-wallet';
import { AdBalanceCard, recentHistory } from './ad-balance-card';
import { CampaignSimulator } from './campaign-simulator';
import { DraftRow } from './draft-row';
import { CampaignList } from './campaign-list';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { CreateAdButton } from '../create-ad-button';
import styles from '../advertise.module.css';
import { JobListSkeleton } from '../../../components/jobs/job-list-skeleton';

function AdList({
  showSimulator,
  prefillEmail,
}: {
  showSimulator: boolean;
  prefillEmail?: string;
}) {
  const [ads, setAds] = useState<AdSummary[]>();
  const [campaigns, setCampaigns] = useState<AdCampaignSummary[]>([]);
  const [campaignsFailed, setCampaignsFailed] = useState(false);
  const [failed, setFailed] = useState(false);
  const { wallet, failed: walletFailed, reload: reloadWallet } = useAdWallet();

  useEffect(() => {
    const request = new AbortController();
    void fetch('/api/ad-drafts', { signal: request.signal })
      .then(readAdDraftResponse<AdSummary[]>)
      .then(setAds)
      .catch(() => {
        if (!request.signal.aborted) setFailed(true);
      });
    void listAdCampaigns(request.signal)
      .then(setCampaigns)
      .catch(() => {
        if (!request.signal.aborted) setCampaignsFailed(true);
      });
    return () => request.abort();
  }, []);

  if (failed)
    return (
      <p role="alert">Could not load your ads. Try refreshing this page.</p>
    );
  if (!ads || (wallet === undefined && !walletFailed))
    return <JobListSkeleton label="Loading your ads…" />;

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
      {walletFailed && (
        <p role="alert">
          Could not load your ad balance. Try refreshing this page.
        </p>
      )}
      {wallet && (
        <AdBalanceCard
          balancePaise={wallet.balancePaise}
          history={recentHistory(wallet.entries)}
          prefillEmail={prefillEmail}
          onAdded={() => void reloadWallet()}
        />
      )}
      <CampaignList
        campaigns={campaigns}
        // An unknown state must not offer direct payment for a wallet ad.
        usesWallet={wallet !== null}
        prefillEmail={prefillEmail}
      />
      {showSimulator && <CampaignSimulator />}
      {campaignsFailed && <p role="alert">Could not load your campaigns.</p>}
      {drafts.length > 0 && (
        <section className={styles.adGroup} aria-labelledby="saved-drafts">
          <h2 id="saved-drafts">Pick up where you left off</h2>
          <ul className={styles.adList}>
            {drafts.map((draft) => (
              <DraftRow
                key={draft.draftId}
                draft={draft}
                onDeleted={() =>
                  setAds((current) =>
                    current?.filter((ad) => ad.draftId !== draft.draftId),
                  )
                }
              />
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
      {ads.length === 0 && campaigns.length === 0 && (
        <p className="empty-panel">
          Your saved drafts and submitted ads will appear here.
        </p>
      )}
    </>
  );
}

export function MyAds({
  showSimulator,
  prefillEmail,
}: {
  showSimulator: boolean;
  prefillEmail?: string;
}) {
  const { accountName, sessionChecked, sessionVersion } = useWorkspace();
  if (!sessionChecked) return <p role="status">Checking your sign-in…</p>;
  if (accountName === null)
    return (
      <>
        <h1>My ads</h1>
        <CreateAdButton inEditor />
      </>
    );
  return (
    <AdList
      key={sessionVersion}
      showSimulator={showSimulator}
      prefillEmail={prefillEmail}
    />
  );
}

'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  adCampaignArtworkUrl,
  getAdCampaign,
  pauseAdCampaign,
  resumeAdCampaign,
  deleteAdCampaign,
  getCampaignDisplayStatus,
  canOwnerDeleteCampaign,
  type AdCampaignDetail,
} from '@/lib/advertise/ad-campaign-client';
import {
  AD_SIZES,
  getAdSizeById,
  type AdSizeId,
} from '@/lib/advertise/ad-sizes';
import {
  changeAdBudget,
  createMoneyRequests,
  type FundingResult,
} from '@/lib/advertise/ad-wallet-client';
import { useAdWallet } from '@/lib/advertise/use-ad-wallet';
import { formatCampaignMoney } from '@/lib/advertise/campaign-budget';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { CampaignPayment } from '../../campaign-payment';
import { CampaignStatusBadge } from '../../campaign-status-badge';
import { CreateAdButton } from '../../create-ad-button';
import { AdPreviewCard } from '../../new/ad-preview-card';
import { PlacementPreviews } from '../../placement-previews';
import { CampaignMetrics } from '../campaign-metrics';
import { AdBudgetControl } from './ad-budget-control';
import styles from '../../advertise.module.css';
import { JobListSkeleton } from '../../../../components/jobs/job-list-skeleton';

const VALID_SIZE_IDS = new Set<string>(AD_SIZES.map(({ id }) => id));

function isAdSizeId(value: string): value is AdSizeId {
  return VALID_SIZE_IDS.has(value);
}

export function CampaignDetailView({
  campaign,
  prefillEmail,
  balancePaise,
  onBalanceChange,
  onUpdated,
  onDeleted,
}: {
  campaign: AdCampaignDetail;
  prefillEmail?: string;
  balancePaise?: number;
  onBalanceChange?: () => void;
  onUpdated?: (updated: AdCampaignDetail) => void;
  onDeleted?: () => void;
}) {
  const savedSizes = campaign.sizes.filter(isAdSizeId);
  const [selectedSize, setSelectedSize] = useState<AdSizeId>(
    savedSizes[0] ?? 'compact',
  );
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState('');
  const noticeText = useRef<HTMLParagraphElement>(null);
  const [shortfallPaise, setShortfallPaise] = useState<number>();
  const [budgetRequests] = useState(createMoneyRequests);

  const activeSize = savedSizes.includes(selectedSize)
    ? selectedSize
    : (savedSizes[0] ?? 'compact');
  const activeSizeConfig = getAdSizeById(activeSize);
  const artworkUrl =
    campaign.format === 'image' && campaign.hasArtwork && savedSizes.length > 0
      ? adCampaignArtworkUrl(campaign, activeSize)
      : null;

  const { usesWallet = false, remainingPaise } = campaign;
  const isPaused = campaign.deliveryState === 'paused';
  const isRejected = campaign.deliveryState === 'rejected';
  const displayStatus = getCampaignDisplayStatus(campaign, usesWallet);
  // A rejected ad keeps its money, so the balance controls do not apply to it.
  const showBudget = usesWallet && !isRejected;
  const canDelete = showBudget || canOwnerDeleteCampaign(campaign);
  const canTogglePause =
    !isRejected && (campaign.status === 'funded' || (usesWallet && isPaused));
  const showOwnerControls = canTogglePause || canDelete;
  const resumePaise = campaign.budgetPaise - campaign.fundedPaise;
  const ownerNote = !showBudget
    ? !canDelete && canTogglePause
      ? 'Pause to stop delivery anytime.'
      : ''
    : isPaused
      ? resumePaise > 0
        ? `Resuming takes ${formatCampaignMoney(resumePaise)} from your ad balance.`
        : remainingPaise > 0
          ? ''
          : 'This ad has used its budget. Raise the budget to show it again.'
      : remainingPaise > 0
        ? `Pausing returns the ${formatCampaignMoney(remainingPaise)} left to your ad balance.`
        : '';

  // The control that was used may be gone after a success, so focus moves here.
  function announce(text: string) {
    setNotice(text);
    requestAnimationFrame(() => noticeText.current?.focus());
  }

  // Runs a change to the ad. False means it was refused or the balance is short.
  async function update(
    action: () => Promise<FundingResult>,
    failure: string,
    walletNotice: string,
  ) {
    if (isPending) return false;
    setIsPending(true);
    setError(undefined);
    setNotice('');
    try {
      const result = await action();
      setShortfallPaise(result.shortfallPaise);
      if (result.shortfallPaise !== undefined) return false;
      onUpdated?.({ ...campaign, ...result });
      if (usesWallet) {
        announce(walletNotice);
        onBalanceChange?.();
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : failure);
      return false;
    } finally {
      setIsPending(false);
    }
  }

  const handlePause = () =>
    update(
      () => pauseAdCampaign(campaign.id),
      'Failed to pause campaign',
      'Ad paused. Its unused money is back in your ad balance.',
    );

  const handleResume = () =>
    update(
      () => resumeAdCampaign(campaign.id),
      'Failed to resume campaign',
      'Ad resumed.',
    );

  async function handleBudget(budgetPaise: number) {
    const saved = await update(
      () =>
        changeAdBudget(campaign.id, {
          budgetPaise,
          requestId: budgetRequests.idFor(budgetPaise),
        }),
      'Failed to change the budget',
      `Budget set to ${formatCampaignMoney(budgetPaise)}.`,
    );
    if (saved) budgetRequests.finish();
    return saved;
  }

  const handleDelete = async () => {
    if (isPending) return;
    setIsPending(true);
    setError(undefined);
    try {
      await deleteAdCampaign(campaign.id);
      onDeleted?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete campaign',
      );
      setIsPending(false);
    }
  };

  return (
    <>
      <Link className={styles.backLink} href="/advertise/my-ads">
        ← Back to My ads
      </Link>

      <header className={styles.detailHeader}>
        <h1>{campaign.headline}</h1>
        <CampaignStatusBadge status={displayStatus} />
      </header>

      {campaign.deliveryState === 'rejected' && (
        <div className={styles.rejectedNotice} role="status">
          <p>This campaign was taken down by Hodivo.</p>
          {/* Safe: React auto-escapes plain text. */}
          {campaign.rejectedReason && <p>{campaign.rejectedReason}</p>}
        </div>
      )}

      {campaign.destinationUrl.startsWith('https://') && (
        <p className={styles.detailMeta}>
          Destination:{' '}
          <a
            href={campaign.destinationUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {campaign.destinationHostname || campaign.destinationUrl}
          </a>
        </p>
      )}

      {campaign.status === 'awaiting-payment' &&
        (!usesWallet || (campaign.checkoutStarted && !isPaused)) && (
          <CampaignPayment
            campaign={campaign}
            checkOnly={usesWallet}
            prefillEmail={prefillEmail}
          />
        )}

      {showBudget && (
        <AdBudgetControl
          budgetPaise={campaign.budgetPaise}
          spentPaise={campaign.spentPaise}
          leftPaise={remainingPaise}
          shortfallPaise={shortfallPaise}
          balancePaise={balancePaise}
          paused={isPaused}
          disabled={isPending}
          prefillEmail={prefillEmail}
          onChangeBudget={handleBudget}
          onBudgetEdited={() => setShortfallPaise(undefined)}
          onMoneyAdded={(amountPaise) => {
            setShortfallPaise(undefined);
            announce(
              `${formatCampaignMoney(amountPaise)} added to your ad balance. Now try again.`,
            );
            onBalanceChange?.();
          }}
        />
      )}
      {usesWallet && (
        <p
          ref={noticeText}
          role="status"
          tabIndex={-1}
          className={styles.paymentStatus}
        >
          {notice}
        </p>
      )}

      <CampaignMetrics
        className={styles.campaignTotals}
        metrics={[
          ...(showBudget
            ? []
            : ([
                ['Budget', formatCampaignMoney(campaign.budgetPaise)],
                ['Funded', formatCampaignMoney(campaign.fundedPaise)],
                ['Spent', formatCampaignMoney(campaign.spentPaise)],
                ['Remaining', formatCampaignMoney(remainingPaise)],
              ] as const)),
          ['Qualified views', campaign.qualifiedViews ?? 0],
          ['Qualified clicks', campaign.qualifiedClicks ?? 0],
        ]}
      />

      {showOwnerControls && (
        <div className={styles.ownerControls}>
          {error && (
            <div className={styles.paymentAlert} role="alert">
              <svg
                className={styles.alertIcon}
                aria-hidden="true"
                viewBox="0 0 16 16"
              >
                <path d="M8 0C3.6 0 0 3.6 0 8s3.6 8 8 8 8-3.6 8-8-3.6-8-8-8zm1 12H7v-2h2v2zm0-3H7V4h2v5z" />
              </svg>
              <span>{error}</span>
            </div>
          )}
          {canTogglePause &&
            (isPaused ? (
              <button
                type="button"
                className={styles.continueButton}
                onClick={handleResume}
                disabled={isPending}
              >
                {isPending && (
                  <span className={styles.spinner} aria-hidden="true" />
                )}
                Resume
              </button>
            ) : (
              <button
                type="button"
                className={styles.continueButton}
                onClick={handlePause}
                disabled={isPending}
              >
                {isPending && (
                  <span className={styles.spinner} aria-hidden="true" />
                )}
                Pause
              </button>
            ))}
          {canDelete &&
            (confirmDelete ? (
              <div className={styles.deleteConfirmation}>
                <p>
                  Are you sure? This cannot be undone.
                  {showBudget &&
                    remainingPaise > 0 &&
                    ` The ${formatCampaignMoney(remainingPaise)} left returns to your ad balance.`}
                </p>
                <div className={styles.paymentActions}>
                  <button
                    type="button"
                    className={`${styles.continueButton} ${styles.dangerButton}`}
                    onClick={handleDelete}
                    disabled={isPending}
                  >
                    {isPending && (
                      <span className={styles.spinner} aria-hidden="true" />
                    )}
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    className={`${styles.continueButton} ${styles.secondaryButton}`}
                    onClick={() => setConfirmDelete(false)}
                    disabled={isPending}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className={`${styles.continueButton} ${styles.quietDangerButton}`}
                onClick={() => setConfirmDelete(true)}
                disabled={isPending}
              >
                Delete
              </button>
            ))}
          {ownerNote && <p className={styles.ownerControlsNote}>{ownerNote}</p>}
        </div>
      )}

      <section
        className={styles.detailSection}
        aria-labelledby="preview-heading"
      >
        <h2 id="preview-heading">Creative preview</h2>
        {savedSizes.length > 0 && (
          <div
            className={styles.sizeTabs}
            role="tablist"
            aria-label="Saved ad sizes"
          >
            {savedSizes.map((sizeId) => {
              const config = getAdSizeById(sizeId);
              const isActive = sizeId === activeSize;
              return (
                <button
                  key={sizeId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={
                    isActive
                      ? `${styles.sizeTab} ${styles.sizeTabActive}`
                      : styles.sizeTab
                  }
                  onClick={() => setSelectedSize(sizeId)}
                >
                  {config.label}
                </button>
              );
            })}
          </div>
        )}

        <AdPreviewCard
          size={activeSizeConfig}
          format={campaign.format}
          headline={campaign.headline}
          description={campaign.description}
          businessName={campaign.businessName}
          destinationHostname={campaign.destinationHostname}
          artwork={
            artworkUrl
              ? {
                  url: artworkUrl,
                  sourceSizeId: activeSize,
                  sourceLabel: activeSizeConfig.label,
                  isFallback: false,
                }
              : null
          }
        />
      </section>

      {campaign.hasArtwork && savedSizes.length > 0 && artworkUrl && (
        <section
          className={styles.detailSection}
          aria-labelledby="placements-heading"
        >
          <h2 id="placements-heading">Placement preview</h2>
          <PlacementPreviews
            creative={{
              url: artworkUrl,
              alt: campaign.businessName || campaign.headline,
            }}
          />
        </section>
      )}
    </>
  );
}

function CampaignDetailLoader({
  campaignId,
  prefillEmail,
}: {
  campaignId: string;
  prefillEmail?: string;
}) {
  const router = useRouter();
  const [campaign, setCampaign] = useState<AdCampaignDetail>();
  const { wallet, reload: reloadWallet } = useAdWallet();
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    void getAdCampaign(campaignId, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) {
          setCampaign(loaded);
          setError(undefined);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Could not load this campaign.',
        );
      });
    return () => controller.abort();
  }, [campaignId]);

  const handleUpdated = (updated: AdCampaignDetail) => {
    setCampaign(updated);
  };

  const handleDeleted = () => {
    router.push('/advertise/my-ads');
  };

  if (error) {
    return (
      <>
        <Link className={styles.backLink} href="/advertise/my-ads">
          ← Back to My ads
        </Link>
        <p role="alert">{error}</p>
      </>
    );
  }
  if (!campaign) return <JobListSkeleton label="Loading campaign…" />;

  return (
    <CampaignDetailView
      campaign={campaign}
      prefillEmail={prefillEmail}
      balancePaise={wallet?.balancePaise}
      onBalanceChange={() => void reloadWallet()}
      onUpdated={handleUpdated}
      onDeleted={handleDeleted}
    />
  );
}

export function CampaignDetail({
  campaignId,
  prefillEmail,
}: {
  campaignId: string;
  prefillEmail?: string;
}) {
  const { accountName, sessionChecked, sessionVersion } = useWorkspace();
  if (!sessionChecked) return <p role="status">Checking your sign-in…</p>;
  if (accountName === null) {
    return (
      <>
        <Link className={styles.backLink} href="/advertise/my-ads">
          ← Back to My ads
        </Link>
        <h1>Campaign details</h1>
        <CreateAdButton inEditor />
      </>
    );
  }
  return (
    <CampaignDetailLoader
      key={`${sessionVersion}:${campaignId}`}
      campaignId={campaignId}
      prefillEmail={prefillEmail}
    />
  );
}

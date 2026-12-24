'use client';

import React, { useEffect, useState } from 'react';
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
import { formatCampaignMoney } from '@/lib/advertise/campaign-budget';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { CampaignPayment } from '../../campaign-payment';
import { CampaignStatusBadge } from '../../campaign-status-badge';
import { CreateAdButton } from '../../create-ad-button';
import { AdPreviewCard } from '../../new/ad-preview-card';
import { PlacementPreviews } from '../../placement-previews';
import { CampaignMetrics } from '../campaign-metrics';
import styles from '../../advertise.module.css';

const VALID_SIZE_IDS = new Set<string>(AD_SIZES.map(({ id }) => id));

function isAdSizeId(value: string): value is AdSizeId {
  return VALID_SIZE_IDS.has(value);
}

export function CampaignDetailView({
  campaign,
  prefillEmail,
  onUpdated,
  onDeleted,
}: {
  campaign: AdCampaignDetail;
  prefillEmail?: string;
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

  const activeSize = savedSizes.includes(selectedSize)
    ? selectedSize
    : (savedSizes[0] ?? 'compact');
  const activeSizeConfig = getAdSizeById(activeSize);
  const artworkUrl =
    campaign.format === 'image' && campaign.hasArtwork && savedSizes.length > 0
      ? adCampaignArtworkUrl(campaign.id, activeSize)
      : null;

  const displayStatus = getCampaignDisplayStatus(campaign);
  const canDelete = canOwnerDeleteCampaign(campaign);
  const canTogglePause =
    campaign.status === 'funded' && campaign.deliveryState !== 'rejected';
  const showOwnerControls = canTogglePause || canDelete;
  const isPaused = campaign.deliveryState === 'paused';

  const handlePause = async () => {
    if (isPending) return;
    setIsPending(true);
    setError(undefined);
    try {
      const updated = await pauseAdCampaign(campaign.id);
      if (onUpdated) {
        onUpdated({ ...campaign, ...updated });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to pause campaign');
    } finally {
      setIsPending(false);
    }
  };

  const handleResume = async () => {
    if (isPending) return;
    setIsPending(true);
    setError(undefined);
    try {
      const updated = await resumeAdCampaign(campaign.id);
      if (onUpdated) {
        onUpdated({ ...campaign, ...updated });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to resume campaign',
      );
    } finally {
      setIsPending(false);
    }
  };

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

      {campaign.status === 'awaiting-payment' && (
        <CampaignPayment campaign={campaign} prefillEmail={prefillEmail} />
      )}

      <CampaignMetrics
        className={styles.campaignTotals}
        metrics={[
          ['Budget', formatCampaignMoney(campaign.budgetPaise)],
          ['Funded', formatCampaignMoney(campaign.fundedPaise)],
          ['Spent', formatCampaignMoney(campaign.spentPaise)],
          ['Remaining', formatCampaignMoney(campaign.remainingPaise)],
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
          {canDelete ? (
            confirmDelete ? (
              <div className={styles.deleteConfirmation}>
                <p>Are you sure? This cannot be undone.</p>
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
            )
          ) : canTogglePause ? (
            <p className={styles.ownerControlsNote}>
              Pause to stop delivery anytime.
            </p>
          ) : null}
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
                  isCroppedFallback: false,
                }
              : null
          }
          isSelected
          onUseSize={() => {}}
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
  if (!campaign) return <p role="status">Loading campaign…</p>;

  return (
    <CampaignDetailView
      campaign={campaign}
      prefillEmail={prefillEmail}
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

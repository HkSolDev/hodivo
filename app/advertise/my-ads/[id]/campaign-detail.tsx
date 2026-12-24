'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  adCampaignArtworkUrl,
  getAdCampaign,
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
}: {
  campaign: AdCampaignDetail;
  prefillEmail?: string;
}) {
  const savedSizes = campaign.sizes.filter(isAdSizeId);
  const [selectedSize, setSelectedSize] = useState<AdSizeId>(
    savedSizes[0] ?? 'compact',
  );
  const activeSize = savedSizes.includes(selectedSize)
    ? selectedSize
    : (savedSizes[0] ?? 'compact');
  const activeSizeConfig = getAdSizeById(activeSize);
  const artworkUrl =
    campaign.format === 'image' && campaign.hasArtwork && savedSizes.length > 0
      ? adCampaignArtworkUrl(campaign.id, activeSize)
      : null;

  return (
    <>
      <Link className={styles.backLink} href="/advertise/my-ads">
        ← Back to My ads
      </Link>

      <header className={styles.detailHeader}>
        <h1>{campaign.headline}</h1>
        <span
          className={
            campaign.status === 'funded'
              ? `${styles.statusBadge} ${styles.statusBadgeFunded}`
              : styles.statusBadge
          }
        >
          {campaign.status === 'funded' ? 'Funded' : 'Awaiting payment'}
        </span>
      </header>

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

      {campaign.status === 'awaiting-payment' && (
        <CampaignPayment campaign={campaign} prefillEmail={prefillEmail} />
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

  return <CampaignDetailView campaign={campaign} prefillEmail={prefillEmail} />;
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

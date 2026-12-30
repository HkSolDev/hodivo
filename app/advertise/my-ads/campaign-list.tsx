import React from 'react';
import Link from 'next/link';
import {
  formatCampaignMoney,
  getCampaignDelivery,
} from '@/lib/advertise/campaign-budget';
import { getCampaignDisplayStatus } from '@/lib/advertise/ad-campaign-client';
import type { AdCampaignSummary } from '@/lib/advertise/ad-campaign-client';
import { CampaignPayment } from '../campaign-payment';
import { CampaignStatusBadge } from '../campaign-status-badge';
import { CampaignMetrics } from './campaign-metrics';
import styles from '../advertise.module.css';

const counts = new Intl.NumberFormat('en-IN');

export function CampaignList({
  campaigns,
  usesWallet = false,
  prefillEmail,
}: {
  campaigns: AdCampaignSummary[];
  usesWallet?: boolean;
  prefillEmail?: string;
}) {
  if (campaigns.length === 0) return null;
  const totals = campaigns.reduce(
    (sum, campaign) => ({
      fundedPaise: sum.fundedPaise + campaign.fundedPaise,
      spentPaise: sum.spentPaise + campaign.spentPaise,
    }),
    { fundedPaise: 0, spentPaise: 0 },
  );
  const metrics = [
    ['Total funded', totals.fundedPaise],
    ['Total spent', totals.spentPaise],
    ['Remaining across campaigns', totals.fundedPaise - totals.spentPaise],
  ] as const;

  return (
    <section className={styles.adGroup} aria-labelledby="saved-campaigns">
      <h2 id="saved-campaigns">Campaigns</h2>
      <CampaignMetrics
        className={styles.campaignTotals}
        metrics={metrics.map(([label, amount]) => [
          label,
          formatCampaignMoney(amount),
        ])}
      />
      <ul className={styles.adList}>
        {campaigns.map((campaign) => {
          const { id, headline, budgetPaise } = campaign;
          const { views, clicks } = getCampaignDelivery(budgetPaise);
          const displayStatus = getCampaignDisplayStatus(campaign, usesWallet);
          return (
            <li className={`${styles.adRow} ${styles.campaignRow}`} key={id}>
              <span>
                <Link href={`/advertise/my-ads/${encodeURIComponent(id)}`}>
                  <strong>{headline}</strong>
                </Link>
                <CampaignStatusBadge status={displayStatus} />
                {campaign.status === 'funded' ? (
                  <small>
                    Total funded {formatCampaignMoney(campaign.fundedPaise)}
                  </small>
                ) : (
                  <small>
                    Up to {counts.format(views)} views or{' '}
                    {counts.format(clicks)} clicks · Shared budget
                  </small>
                )}
              </span>
              {campaign.status === 'funded' ? (
                <CampaignMetrics
                  className={styles.campaignStats}
                  metrics={[
                    // Preview campaigns do not serve ads.
                    ['Qualified views', campaign.qualifiedViews ?? 0],
                    ['Qualified clicks', campaign.qualifiedClicks ?? 0],
                    ['Amount spent', formatCampaignMoney(campaign.spentPaise)],
                    [
                      'Remaining balance',
                      formatCampaignMoney(campaign.remainingPaise),
                    ],
                  ]}
                />
              ) : (
                <>
                  <small>Budget {formatCampaignMoney(budgetPaise)}</small>
                  {!usesWallet ? (
                    <CampaignPayment
                      campaign={campaign}
                      prefillEmail={prefillEmail}
                    />
                  ) : (
                    campaign.deliveryState !== 'rejected' && (
                      <Link
                        className="button button-secondary"
                        href={`/advertise/my-ads/${encodeURIComponent(id)}`}
                      >
                        {campaign.deliveryState === 'paused'
                          ? 'Resume ad'
                          : 'Start ad'}
                        <span className={styles.srOnly}>: {headline}</span>
                      </Link>
                    )
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p className={styles.subtitle}>
        Live campaigns serve automatically once direct slots are enabled. Pause
        or resume anytime from campaign details.
      </p>
    </section>
  );
}

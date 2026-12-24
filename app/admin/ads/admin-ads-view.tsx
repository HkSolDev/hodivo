'use client';

import React, { useState } from 'react';
import {
  adminAdCampaignArtworkUrl,
  getCampaignDisplayStatus,
  rejectAdminAdCampaign,
  restoreAdminAdCampaign,
  type AdminAdCampaignItem,
} from '@/lib/advertise/ad-campaign-client';
import { AD_SIZES, type AdSizeId } from '@/lib/advertise/ad-sizes';
import { formatCampaignMoney } from '@/lib/advertise/campaign-budget';
import { CampaignStatusBadge } from '../../advertise/campaign-status-badge';
import styles from '../../advertise/advertise.module.css';

const VALID_SIZE_IDS = new Set<string>(AD_SIZES.map(({ id }) => id));
const isAdSizeId = (v: string): v is AdSizeId => VALID_SIZE_IDS.has(v);

export function AdminAdsView({
  initialItems,
  total,
  error,
}: {
  initialItems: AdminAdCampaignItem[];
  total: number;
  error: string | null;
}) {
  const [items, setItems] = useState<AdminAdCampaignItem[]>(initialItems);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});

  async function handleAction(
    item: AdminAdCampaignItem,
    action: 'reject' | 'restore',
  ) {
    if (pendingId) return;
    setPendingId(item.id);
    setItemErrors((prev) => ({ ...prev, [item.id]: '' }));
    try {
      const updated =
        action === 'reject'
          ? await rejectAdminAdCampaign(item.id, reasons[item.id])
          : await restoreAdminAdCampaign(item.id);
      setItems((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, ...updated } : r)),
      );
      if (action === 'reject')
        setReasons((prev) => ({ ...prev, [item.id]: '' }));
    } catch (err) {
      setItemErrors((prev) => ({
        ...prev,
        [item.id]:
          err instanceof Error ? err.message : `Failed to ${action} campaign`,
      }));
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className={`container ${styles.page}`}>
      <header>
        <h1>Ad moderation</h1>
        <p className={styles.subtitle}>
          {error ? 'Unable to load campaigns.' : `${total} total campaigns`}
        </p>
      </header>
      {error ? (
        <div className={styles.paymentAlert} role="alert">
          <span>{error}</span>
        </div>
      ) : items.length === 0 ? (
        <p className={styles.subtitle}>No ad campaigns found.</p>
      ) : (
        <ul className={styles.adminList}>
          {items.map((item) => {
            const firstSize = item.sizes.find(isAdSizeId);
            const status = getCampaignDisplayStatus(item);
            const isPending = pendingId === item.id;
            return (
              <li className={styles.adminCard} key={item.id}>
                {item.hasArtwork && firstSize && (
                  <img
                    className={styles.adminThumb}
                    src={adminAdCampaignArtworkUrl(item.id, firstSize)}
                    alt={item.businessName || item.headline}
                  />
                )}
                <div className={styles.detailHeader}>
                  <h2>{item.headline}</h2>
                  <CampaignStatusBadge status={status} />
                </div>
                <p className={styles.detailMeta}>
                  Owner: {item.ownerEmail}
                  {item.businessName ? ` · ${item.businessName}` : ''}
                </p>
                {item.destinationUrl.startsWith('https://') && (
                  <p className={styles.detailMeta}>
                    <a
                      href={item.destinationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {item.destinationHostname || item.destinationUrl}
                    </a>
                  </p>
                )}
                <p className={styles.detailMeta}>
                  Budget {formatCampaignMoney(item.budgetPaise)} · Funded{' '}
                  {formatCampaignMoney(item.fundedPaise)} · Spent{' '}
                  {formatCampaignMoney(item.spentPaise)} · Remaining{' '}
                  {formatCampaignMoney(item.remainingPaise)}
                </p>
                {itemErrors[item.id] && (
                  <div className={styles.paymentAlert} role="alert">
                    <span>{itemErrors[item.id]}</span>
                  </div>
                )}
                {item.deliveryState === 'rejected' ? (
                  <div className={styles.ownerControls}>
                    <div className={styles.rejectedNotice} role="status">
                      <p>Rejected by Hodivo.</p>
                      {item.rejectedReason && <p>{item.rejectedReason}</p>}
                    </div>
                    <button
                      type="button"
                      className={styles.continueButton}
                      onClick={() => void handleAction(item, 'restore')}
                      disabled={isPending}
                    >
                      Restore
                    </button>
                  </div>
                ) : (
                  <div className={styles.adminRejectForm}>
                    <label className={styles.adminRejectField}>
                      <span>Reason (optional)</span>
                      <input
                        type="text"
                        maxLength={300}
                        aria-label={`Rejection reason for ${item.headline}`}
                        value={reasons[item.id] ?? ''}
                        onChange={(e) =>
                          setReasons((p) => ({
                            ...p,
                            [item.id]: e.target.value,
                          }))
                        }
                        disabled={isPending}
                      />
                    </label>
                    <button
                      type="button"
                      className={`${styles.continueButton} ${styles.dangerButton}`}
                      onClick={() => void handleAction(item, 'reject')}
                      disabled={isPending}
                    >
                      Reject
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

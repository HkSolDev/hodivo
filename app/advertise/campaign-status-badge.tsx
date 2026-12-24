import React from 'react';
import type { getCampaignDisplayStatus } from '@/lib/advertise/ad-campaign-client';
import styles from './advertise.module.css';

const BADGE_CLASSES: Partial<
  Record<ReturnType<typeof getCampaignDisplayStatus>['key'], string>
> = {
  live: styles.statusBadgeLive,
  paused: styles.statusBadgePaused,
  rejected: styles.statusBadgeRejected,
  'out-of-budget': styles.statusBadgeOutOfBudget,
};

export function CampaignStatusBadge({
  status,
}: {
  status: ReturnType<typeof getCampaignDisplayStatus>;
}) {
  const modifier = BADGE_CLASSES[status.key];
  const className = modifier
    ? `${styles.statusBadge} ${modifier}`
    : styles.statusBadge;
  return <span className={className}>{status.label}</span>;
}

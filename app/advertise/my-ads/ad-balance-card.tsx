import React from 'react';
import type { AdWallet } from '@/lib/advertise/ad-wallet-client';
import { formatCampaignMoney } from '@/lib/advertise/campaign-budget';
import { AddMoney } from './add-money';
import styles from '../advertise.module.css';
import fields from '../new/ad-editor.module.css';

const RECENT_ENTRIES = 5;

const LABELS: Record<AdWallet['entries'][number]['kind'], string> = {
  TOPUP: 'Added',
  ALLOCATE: 'Given to an ad',
  RELEASE: 'Returned from an ad',
  REFUND: 'Refunded',
  ADJUSTMENT: 'Corrected by Hodivo',
};

type HistoryItem = {
  id: string;
  label: string;
  amountPaise: number;
  createdAt?: string;
};

export function recentHistory(entries: AdWallet['entries']): HistoryItem[] {
  return entries
    .slice(0, RECENT_ENTRIES)
    .map(({ kind, ...entry }) => ({ ...entry, label: LABELS[kind] }));
}

export function AdBalanceCard({
  balancePaise,
  history,
  prefillEmail,
  onAdded,
}: {
  balancePaise: number;
  history: HistoryItem[];
  prefillEmail?: string;
  onAdded?: () => void;
}) {
  return (
    <section className={fields.sectionCard} aria-labelledby="ad-balance">
      <div>
        <h2 id="ad-balance" className={fields.sectionTitle}>
          Ad balance
        </h2>
        <p className={styles.balanceAmount}>
          {formatCampaignMoney(balancePaise)}
        </p>
        <p className={fields.fieldHelp}>
          Use it to run your ads. Unused money comes back when you pause or
          delete an ad.
        </p>
      </div>
      <AddMoney prefillEmail={prefillEmail} onAdded={onAdded} />
      {history.length > 0 && (
        <div>
          <h3 className={fields.label}>Recent activity</h3>
          <ul className={styles.balanceHistory}>
            {history.map(({ id, label, amountPaise, createdAt }) => (
              <li key={id}>
                <span>
                  {label}
                  {createdAt && (
                    <time dateTime={createdAt}>
                      {new Date(createdAt).toLocaleDateString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        dateStyle: 'medium',
                      })}
                    </time>
                  )}
                </span>
                <span>
                  {amountPaise > 0 && '+'}
                  {formatCampaignMoney(amountPaise)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

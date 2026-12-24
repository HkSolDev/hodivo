'use client';

import {
  saveAdCampaign,
  type AdCampaignSummary,
} from '@/lib/advertise/ad-campaign-client';
import React, { useEffect, useId, useRef, useState } from 'react';
import { loadRazorpayCheckout } from '../razorpay-checkout';
import {
  CLICK_COST_PAISE,
  MIN_CAMPAIGN_BUDGET_PAISE,
  VIEW_COST_PAISE,
  formatCampaignMoney,
  getCampaignBudget,
  getCampaignDelivery,
} from '../../../lib/advertise/campaign-budget';
import styles from './ad-editor.module.css';
import { CampaignPayment } from '../campaign-payment';
import layout from './campaign-setup.module.css';

const counts = new Intl.NumberFormat('en-IN');

export function CampaignSetup({
  draftId,
  amount,
  onAmountChange,
  onBack,
  prefillEmail,
}: {
  draftId: string;
  amount: string;
  onAmountChange: (amount: string) => void;
  onBack: () => void;
  prefillEmail?: string;
}) {
  const [campaign, setCampaign] = useState<AdCampaignSummary>();
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const helpId = useId();
  const budget = campaign
    ? getCampaignDelivery(campaign.budgetPaise)
    : getCampaignBudget(amount);
  useEffect(() => heading.current?.focus(), []);
  // Preload checkout.js on mount so modal opening is fast; ignore preload
  // errors here and surface them only when the user actually clicks checkout.
  useEffect(() => {
    void loadRazorpayCheckout().catch(() => {});
  }, []);

  async function createCampaign() {
    if (!budget) throw new Error('Enter a valid campaign budget.');
    const saved = await saveAdCampaign(draftId, budget.paise);
    setCampaign(saved);
    return saved;
  }

  return (
    <section
      className={`${styles.sectionCard} ${layout.panel}`}
      aria-labelledby={headingId}
    >
      <h2
        id={headingId}
        ref={heading}
        tabIndex={-1}
        className={`${styles.sectionTitle} ${layout.heading}`}
      >
        Campaign budget
      </h2>
      {campaign ? (
        <>
          <p>
            Campaign amount{' '}
            <strong>{formatCampaignMoney(campaign.budgetPaise)}</strong>
          </p>
        </>
      ) : (
        <>
          <label className={`${styles.fieldGroup} ${layout.amount}`}>
            <span className={styles.label}>Budget amount (₹)</span>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              aria-describedby={helpId}
              aria-invalid={!budget}
              disabled={saving}
              onChange={(event) => onAmountChange(event.target.value)}
              onBlur={() => {
                if (budget) {
                  onAmountChange(
                    formatCampaignMoney(budget.paise).replace(/[₹,]/g, ''),
                  );
                }
              }}
            />
          </label>
          <p id={helpId} className={styles.fieldHelp}>
            Minimum {formatCampaignMoney(MIN_CAMPAIGN_BUDGET_PAISE)}. Enter up
            to two decimal places.
          </p>
        </>
      )}
      <div aria-live="polite" aria-atomic="true">
        {budget ? (
          <>
            <dl className={layout.delivery}>
              {[
                {
                  label: 'Qualified views',
                  count: budget.views,
                  rate: VIEW_COST_PAISE,
                  unit: 'view',
                },
                {
                  label: 'Qualified clicks',
                  count: budget.clicks,
                  rate: CLICK_COST_PAISE,
                  unit: 'click',
                },
              ].map(({ label, count, rate, unit }) => (
                <div className={layout.metric} key={unit}>
                  <dt>{label}</dt>
                  <dd className={layout.limit}>
                    Up to <strong>{counts.format(count)}</strong>
                  </dd>
                  <dd className={layout.rate}>
                    {formatCampaignMoney(rate)} per {unit}
                  </dd>
                </div>
              ))}
            </dl>
            <p className={styles.fieldHelp}>
              Views and clicks share your balance. For example,{' '}
              {formatCampaignMoney(budget.paise)} can cover{' '}
              {counts.format(budget.viewsWithOneClick)} views (including the
              clicked view) and 1 click. Actual delivery can vary.
            </p>
          </>
        ) : (
          <p className={styles.fieldHelp}>
            Enter a valid budget to see delivery limits.
          </p>
        )}
      </div>
      <p className={styles.fieldHelp}>
        In Live Mode, Razorpay will charge the campaign amount if you confirm
        payment. Your ad will not run while delivery is paused.{' '}
        <a href="mailto:ads@alerts.hodivo.app">Contact billing support</a>.
      </p>
      <div className={`${styles.draftActions} ${layout.actions}`}>
        <button
          className="button button-secondary"
          type="button"
          disabled={saving}
          onClick={onBack}
        >
          Back to ad
        </button>
        <CampaignPayment
          campaign={campaign}
          createCampaign={createCampaign}
          disabled={!budget}
          onBusyChange={setSaving}
          prefillEmail={prefillEmail}
        />
      </div>
    </section>
  );
}

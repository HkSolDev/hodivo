'use client';

import {
  saveAdCampaign,
  type AdCampaignSummary,
} from '@/lib/advertise/ad-campaign-client';
import { useEffect, useId, useRef, useState } from 'react';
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
}: {
  draftId: string;
  amount: string;
  onAmountChange: (amount: string) => void;
  onBack: () => void;
}) {
  const [campaign, setCampaign] = useState<AdCampaignSummary>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const showPayment = campaign !== undefined;
  const heading = useRef<HTMLHeadingElement>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const helpId = useId();
  const budget = campaign
    ? getCampaignDelivery(campaign.budgetPaise)
    : getCampaignBudget(amount);
  useEffect(() => heading.current?.focus(), [showPayment]);
  useEffect(() => {
    if (saveError && !saving) amountInput.current?.focus();
  }, [saveError, saving]);

  async function continueToPayment() {
    if (!budget || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      setCampaign(await saveAdCampaign(draftId, budget.paise));
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : 'Could not save your campaign.',
      );
    } finally {
      setSaving(false);
    }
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
        {showPayment ? 'Payment summary' : 'Campaign budget'}
      </h2>
      {campaign ? (
        <>
          <p>
            Campaign amount{' '}
            <strong>{formatCampaignMoney(campaign.budgetPaise)}</strong>
          </p>
          <CampaignPayment key={campaign.id} campaign={campaign} />
        </>
      ) : (
        <>
          <label className={`${styles.fieldGroup} ${layout.amount}`}>
            <span className={styles.label}>Budget amount (₹)</span>
            <input
              ref={amountInput}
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
      {saveError && (
        <p role="alert" className={styles.fieldHelp}>
          {saveError}
        </p>
      )}
      <div className={`${styles.draftActions} ${layout.actions}`}>
        <button
          className="button button-secondary"
          type="button"
          disabled={saving}
          onClick={showPayment ? () => setCampaign(undefined) : onBack}
        >
          {showPayment ? 'Back to budget' : 'Back to ad'}
        </button>
        {!showPayment && (
          <button
            className={`button ${styles.continueButton}`}
            type="button"
            disabled={!budget || saving}
            onClick={() => void continueToPayment()}
          >
            {saving ? 'Saving campaign…' : 'Continue to payment'}
          </button>
        )}
      </div>
    </section>
  );
}

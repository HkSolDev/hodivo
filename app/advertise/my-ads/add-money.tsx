'use client';

import React, { useRef, useState } from 'react';
import {
  confirmAdWalletTopup,
  createMoneyRequests,
  prepareAdWalletTopup,
} from '@/lib/advertise/ad-wallet-client';
import {
  MAX_TOPUP_PAISE,
  MIN_CAMPAIGN_BUDGET_PAISE,
  campaignMoneyInput,
  formatCampaignMoney,
  getCampaignBudget,
} from '@/lib/advertise/campaign-budget';
import { MoneyField } from '../money-field';
import { PaymentAlert } from '../payment-alert';
import {
  loadRazorpayCheckout,
  openRazorpayCheckout,
} from '../razorpay-checkout';
import styles from '../advertise.module.css';

const PRESETS_PAISE = [10_000, 50_000, 100_000, 500_000];

type PaymentStep =
  'idle' | 'preparing' | 'checking' | 'pending' | 'failed' | 'closed' | 'added';

function stepMessage(step: PaymentStep, amount: string) {
  if (step === 'preparing') return 'Preparing your payment…';
  if (step === 'checking') return 'Checking your payment…';
  if (step === 'pending')
    return `Waiting for confirmation of ${amount}. Do not pay again.`;
  if (step === 'failed') return 'The payment failed. You can try again.';
  if (step === 'closed') return 'The payment was not completed. Try again.';
  if (step === 'added') return `${amount} added to your ad balance.`;
  return '';
}

export function AddMoney({
  suggestedPaise = 50_000,
  prefillEmail,
  onAdded,
}: {
  suggestedPaise?: number;
  prefillEmail?: string;
  onAdded?: (amountPaise: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [step, setStep] = useState<PaymentStep>('idle');
  const [error, setError] = useState('');
  const [requests] = useState(createMoneyRequests);
  const trigger = useRef<HTMLButtonElement>(null);

  const typed = getCampaignBudget(amount)?.paise;
  const paise = typed && typed <= MAX_TOPUP_PAISE ? typed : undefined;
  const busy = step === 'preparing' || step === 'checking';
  // Money may already be on its way, so nothing here may start another payment.
  const locked = step === 'pending' || step === 'checking';
  const message = stepMessage(step, formatCampaignMoney(paise ?? 0));

  function toggle() {
    if (!open) {
      const suggested = Math.max(suggestedPaise, MIN_CAMPAIGN_BUDGET_PAISE);
      setAmount(campaignMoneyInput(Math.min(suggested, MAX_TOPUP_PAISE)));
      // Preloading makes Checkout open quickly; a failure shows on payment.
      void loadRazorpayCheckout().catch(() => {});
    }
    setStep('idle');
    setError('');
    setOpen(!open);
    // The Cancel button disappears, so keyboard focus returns to where it began.
    if (open) requestAnimationFrame(() => trigger.current?.focus());
  }

  async function submit(checkOnly: boolean) {
    if (!paise || busy) return;
    const requestId = requests.idFor(paise);
    // Once Checkout has opened, an unclear answer may hide a real payment, so it
    // is checked again instead of offering a second one.
    let mayBePaid = checkOnly;
    let callback;
    setError('');
    try {
      if (!checkOnly) {
        setStep('preparing');
        const Razorpay = await loadRazorpayCheckout();
        const { order, preparation } = await prepareAdWalletTopup({
          amountPaise: paise,
          requestId,
        });
        if (preparation === 'preparing' || preparation === 'rejected') {
          // This order never opened, so nothing can be paid on it.
          requests.finish();
          throw new Error(
            'Could not start the payment. You were not charged. Try again.',
          );
        }
        mayBePaid = true;
        if (order)
          callback = await openRazorpayCheckout(Razorpay, order, prefillEmail);
      }
      setStep('checking');
      const { state } = await confirmAdWalletTopup(requestId, callback);
      if (state === 'captured') {
        requests.finish();
        setStep('added');
        setOpen(false);
        onAdded?.(paise);
      } else if (state === 'failed') setStep('failed');
      else setStep(state === 'pending' || callback ? 'pending' : 'closed');
    } catch (cause) {
      setStep(mayBePaid ? 'pending' : 'idle');
      setError(
        cause instanceof Error ? cause.message : 'Could not check payment.',
      );
    }
  }

  return (
    <div className={styles.paymentPanel}>
      {!open && (
        <div>
          <button
            ref={trigger}
            type="button"
            className="button button-secondary"
            onClick={toggle}
          >
            Add money
          </button>
        </div>
      )}
      {open && (
        <form
          className={styles.paymentPanel}
          onSubmit={(event) => {
            event.preventDefault();
            void submit(step === 'pending');
          }}
        >
          {!locked && (
            <>
              <div
                className={styles.sizeTabs}
                role="group"
                aria-label="Choose an amount"
              >
                {PRESETS_PAISE.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`${styles.sizeTab} ${preset === paise ? styles.sizeTabActive : ''}`}
                    aria-pressed={preset === paise}
                    autoFocus={preset === PRESETS_PAISE[0]}
                    disabled={busy}
                    onClick={() => setAmount(campaignMoneyInput(preset))}
                  >
                    {formatCampaignMoney(preset).replace(/\.00$/, '')}
                  </button>
                ))}
              </div>
              <MoneyField
                label="Amount (₹)"
                help={`From ${formatCampaignMoney(MIN_CAMPAIGN_BUDGET_PAISE)} to ${formatCampaignMoney(MAX_TOPUP_PAISE)} per payment.`}
                value={amount}
                invalid={!paise}
                disabled={busy}
                onChange={setAmount}
              />
            </>
          )}
          <div className={styles.paymentActions}>
            <button
              type="submit"
              className={styles.continueButton}
              disabled={!paise || busy}
            >
              {busy && <span className={styles.spinner} aria-hidden="true" />}
              {locked
                ? 'Check payment'
                : paise
                  ? `Pay ${formatCampaignMoney(paise)}`
                  : 'Pay'}
            </button>
            {!locked && (
              <button
                type="button"
                className="button button-secondary"
                disabled={busy}
                onClick={toggle}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
      <p
        role="status"
        className={`${styles.paymentStatus} ${step === 'pending' ? styles.statusWarning : step === 'failed' ? styles.statusDanger : ''}`}
      >
        {message}
      </p>
      {error && <PaymentAlert>{error}</PaymentAlert>}
    </div>
  );
}

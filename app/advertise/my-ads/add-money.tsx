'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useWorkspace } from '@/components/providers/workspace-provider';
import type { RazorpayCheckoutCallback } from '@/lib/advertise/ad-campaign-client';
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
import {
  canStartOver,
  clearPendingTopup,
  readPendingTopup,
  savePendingTopup,
  topupResult,
  type PendingTopup,
} from '@/lib/advertise/pending-topup';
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

function errorText(cause: unknown) {
  return cause instanceof Error ? cause.message : 'Could not check payment.';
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
  const [pending, setPending] = useState<PendingTopup>();
  const [requests] = useState(createMoneyRequests);
  const trigger = useRef<HTMLButtonElement>(null);

  const account = useWorkspace().accountId ?? '';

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
    if (open) focusTrigger();
  }

  function focusTrigger() {
    requestAnimationFrame(() => trigger.current?.focus());
  }

  async function check(
    topup: PendingTopup,
    {
      callback,
      byUser,
    }: { callback?: RazorpayCheckoutCallback; byUser: boolean },
  ) {
    setPending(topup);
    setAmount(campaignMoneyInput(topup.amountPaise));
    setStep('checking');
    setError('');
    try {
      const { state } = await confirmAdWalletTopup(topup.requestId, callback);
      const result = topupResult(state, topup.dismissed);
      if (result !== 'pending') {
        clearPendingTopup(account, topup.requestId);
        setPending(undefined);
      }
      setStep(result);
      if (result === 'added') {
        requests.finish();
        setOpen(false);
        if (byUser) focusTrigger();
        onAdded?.(topup.amountPaise);
      }
    } catch (cause) {
      setStep('pending');
      setError(errorText(cause));
    }
  }

  useEffect(() => {
    const saved = readPendingTopup(account);
    if (saved) void check(saved, { byUser: false });
    // Only the account decides whose payment to look up.
  }, [account]);

  async function pay() {
    if (!paise || busy) return;
    const requestId = requests.idFor(paise);
    setError('');
    setStep('preparing');
    try {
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
      // Another tab may have opened Checkout since this one loaded.
      const other = readPendingTopup(account);
      if (other) return void check(other, { byUser: true });

      const topup = {
        requestId,
        orderId: order?.id ?? null,
        amountPaise: paise,
        startedAt: Date.now(),
        dismissed: false,
      };
      savePendingTopup(account, topup);
      const callback =
        order && (await openRazorpayCheckout(Razorpay, order, prefillEmail));
      const closed = { ...topup, dismissed: !callback };
      savePendingTopup(account, closed);
      await check(closed, { callback: callback ?? undefined, byUser: true });
    } catch (cause) {
      clearPendingTopup(account, requestId);
      setStep('idle');
      setError(errorText(cause));
    }
  }

  function startOver() {
    if (pending) clearPendingTopup(account, pending.requestId);
    requests.finish();
    setPending(undefined);
    setStep('idle');
    setError('');
    setOpen(true);
  }

  return (
    <div className={styles.paymentPanel}>
      {!open && !locked && (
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
      {(open || locked) && (
        <form
          className={styles.paymentPanel}
          onSubmit={(event) => {
            event.preventDefault();
            void (pending ? check(pending, { byUser: true }) : pay());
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
            {step === 'pending' && pending && canStartOver(pending) && (
              <button
                type="button"
                className="button button-secondary"
                onClick={startOver}
              >
                Start a new payment
              </button>
            )}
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

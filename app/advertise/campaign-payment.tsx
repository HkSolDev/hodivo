'use client';

import React, { useRef, useState } from 'react';
import styles from './advertise.module.css';
import {
  checkCampaignCheckout,
  checkCampaignPayment,
  prepareCampaignCheckout,
  type AdCampaignSummary,
  type CampaignPaymentResult,
  type CampaignConfirmation,
} from '@/lib/advertise/ad-campaign-client';
import { formatCampaignMoney } from '@/lib/advertise/campaign-budget';
import {
  loadRazorpayCheckout,
  openRazorpayCheckout,
} from './razorpay-checkout';

type PendingAction = 'prepare' | 'status' | 'check' | 'pay' | null;

export type PaymentConfirmationTransition = {
  confirmedCampaign: AdCampaignSummary | undefined;
  confirmation: CampaignConfirmation['state'];
  paymentPending: boolean | 'check-checkout-status';
};

// Applies an incoming payment confirmation response without letting a stale
// non-captured response downgrade a campaign already confirmed as funded.
export function applyPaymentConfirmationState(
  currentConfirmed: AdCampaignSummary | undefined,
  incoming: CampaignConfirmation,
): PaymentConfirmationTransition {
  if (
    currentConfirmed?.status === 'funded' &&
    incoming.state !== 'captured'
  ) {
    return {
      confirmedCampaign: currentConfirmed,
      confirmation: 'captured',
      paymentPending: true,
    };
  }
  if (incoming.state === 'captured') {
    return {
      confirmedCampaign: incoming.campaign ?? currentConfirmed,
      confirmation: 'captured',
      paymentPending: true,
    };
  }
  if (incoming.state === 'pending') {
    return {
      confirmedCampaign: currentConfirmed,
      confirmation: 'pending',
      paymentPending: true,
    };
  }
  return {
    confirmedCampaign: currentConfirmed,
    confirmation: incoming.state,
    paymentPending: 'check-checkout-status',
  };
}

function paymentStatus(
  pending: PendingAction,
  preparation: CampaignPaymentResult['preparation'],
  fastCheckout: boolean,
) {
  if (pending === 'prepare') return 'Preparing checkout…';
  if (pending === 'status') return 'Checking checkout status…';
  if (pending === 'check') return 'Checking payment…';
  if (pending === 'pay') return 'Opening Razorpay Checkout…';
  if (preparation === 'preparing') return 'Preparing checkout';
  if (preparation === 'ready') {
    return fastCheckout
      ? 'Review and pay securely with Razorpay'
      : 'Checkout ready';
  }
  if (preparation === 'rejected') return 'Checkout could not be prepared';
  return 'Awaiting payment';
}

// Renders checkout preparation, Razorpay payment, and payment verification controls
// for a campaign, keeping confirmed primary totals separate from preparation state.
export function CampaignPayment({
  campaign,
  createCampaign,
  disabled = false,
  onBusyChange,
  prefillEmail,
}: {
  campaign?: AdCampaignSummary;
  createCampaign?: () => Promise<AdCampaignSummary>;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  prefillEmail?: string;
}) {
  const [result, setResult] = useState<CampaignPaymentResult>();
  const [confirmedCampaign, setConfirmedCampaign] =
    useState<AdCampaignSummary>();
  const [pending, setPending] = useState<PendingAction>(null);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] =
    useState<CampaignConfirmation['state']>();
  const [paymentPending, setPaymentPending] = useState(false);
  const inFlight = useRef(false);
  const current = confirmedCampaign ?? result?.campaign ?? campaign;
  const preparation = result?.preparation ?? null;
  const isPreparing = preparation === 'preparing';
  const retryAttempt = result?.retryAttempt ?? undefined;
  const prepareLabel = isPreparing
    ? 'Check checkout status'
    : retryAttempt === undefined
      ? createCampaign
        ? 'Continue to checkout'
        : 'Prepare checkout'
      : 'Retry';

  // Runs checkout preparation, Razorpay modal opening, or payment confirmation while
  // guarding against duplicate payment attempts when a payment is pending or captured.
  async function update(action: Exclude<PendingAction, null>) {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    onBusyChange?.(true);
    setPending(action);
    setError('');
    try {
      const target = current ?? (await createCampaign?.());
      if (!target || target.status === 'funded') return;
      let shouldOpen = action === 'pay';
      if (action === 'prepare' || action === 'status') {
        const prepared = await prepareCampaignCheckout(target.id, retryAttempt);
        setResult(prepared);
        // Open Razorpay in one click for both /advertise/new and My ads once
        // preparation is ready; checkout-status still runs right before opening.
        shouldOpen = Boolean(
          prepared.preparation === 'ready' &&
          prepared.campaign.status !== 'funded',
        );
      }
      if (shouldOpen || action === 'check') {
        let callback;
        if (shouldOpen) {
          setPending('pay');
          const Razorpay = await loadRazorpayCheckout();
          // Check provider state after script loading, immediately before opening,
          // and only mark paymentPending once checkout is confirmed ready or pending.
          const checkout = await checkCampaignCheckout(target.id);
          if (checkout.state !== 'ready') {
            if (checkout.state === 'pending') setPaymentPending(true);
            return;
          }
          setPaymentPending(true);
          callback = await openRazorpayCheckout(
            Razorpay,
            checkout.order,
            prefillEmail,
          );
          setPending('check');
        } else {
          setConfirmation(undefined);
        }
        const verified = await checkCampaignPayment(target.id, callback);
        const next = applyPaymentConfirmationState(confirmedCampaign, verified);
        setConfirmation(next.confirmation);
        if (next.confirmedCampaign !== confirmedCampaign) {
          setConfirmedCampaign(next.confirmedCampaign);
        }
        if (next.paymentPending === 'check-checkout-status') {
          setPaymentPending(
            (await checkCampaignCheckout(target.id)).state === 'pending',
          );
        } else {
          setPaymentPending(next.paymentPending);
        }
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Could not check payment.',
      );
    } finally {
      inFlight.current = false;
      onBusyChange?.(false);
      setPending(null);
    }
  }

  if (current?.status === 'funded') {
    return (
      <p role="status" className={styles.fundedSummary}>
        Funded {formatCampaignMoney(current.fundedPaise)} · Spent{' '}
        {formatCampaignMoney(current.spentPaise)} · Remaining{' '}
        {formatCampaignMoney(current.remainingPaise)}
      </p>
    );
  }

  // Decide the button-level and caption-level status text. While a request is in flight,
  // progress renders inside the active button instead of repeating above it.
  const isBusy = pending !== null;
  const busyLabel =
    pending === 'prepare'
      ? 'Preparing checkout…'
      : pending === 'status'
        ? 'Checking status…'
        : pending === 'pay'
          ? 'Opening Razorpay…'
          : pending === 'check'
            ? 'Checking payment…'
            : '';
  const statusText = isBusy
    ? paymentStatus(pending, preparation, Boolean(createCampaign))
    : confirmation === 'captured'
      ? 'Payment verified'
      : confirmation === 'pending'
        ? 'Payment awaiting confirmation — check payment status before retrying'
        : paymentPending
          ? 'Check payment status before retrying'
          : confirmation === 'failed'
            ? 'Payment failed'
            : paymentStatus(pending, preparation, Boolean(createCampaign));
  const statusTone = isBusy
    ? undefined
    : confirmation === 'captured'
      ? undefined
      : confirmation === 'pending' || paymentPending
        ? 'warning'
        : confirmation === 'failed'
          ? 'danger'
          : undefined;
  const statusClassName = [
    styles.paymentStatus,
    statusTone === 'warning'
      ? styles.statusWarning
      : statusTone === 'danger'
        ? styles.statusDanger
        : '',
  ]
    .filter(Boolean)
    .join(' ');
  const showVisibleStatus =
    !isBusy &&
    (confirmation === 'captured' ||
      confirmation === 'pending' ||
      paymentPending ||
      confirmation === 'failed' ||
      preparation === 'rejected' ||
      (!createCampaign && Boolean(current)));
  const checkVisible =
    (Boolean(current?.checkoutStarted) ||
      paymentPending ||
      preparation === 'ready') &&
    (!createCampaign || !isBusy);
  const primaryBusy = isBusy && (pending !== 'check' || !checkVisible);
  const checkBusy = isBusy && pending === 'check' && checkVisible;

  return (
    <div className={styles.paymentPanel}>
      {showVisibleStatus ? (
        <p role="status" className={statusClassName}>
          {statusTone && (
            <span className={styles.statusDot} aria-hidden="true" />
          )}
          <span>{statusText}</span>
        </p>
      ) : (
        isBusy && (
          <p role="status" className={styles.srOnly}>
            {statusText}
          </p>
        )
      )}
      <div className={styles.paymentActions}>
        {preparation !== 'ready' && (
          <button
            className={`button ${styles.continueButton}`}
            type="button"
            disabled={disabled || isBusy}
            onClick={() => void update(isPreparing ? 'status' : 'prepare')}
          >
            {primaryBusy && (
              <span className={styles.spinner} aria-hidden="true" />
            )}
            <span>{primaryBusy ? busyLabel : prepareLabel}</span>
          </button>
        )}
        {preparation === 'ready' &&
          (createCampaign || !current?.checkoutStarted) &&
          !paymentPending && (
            <button
              className={`button ${styles.continueButton}`}
              type="button"
              disabled={disabled || isBusy}
              onClick={() => void update('pay')}
            >
              {primaryBusy && (
                <span className={styles.spinner} aria-hidden="true" />
              )}
              <span>
                {primaryBusy
                  ? busyLabel
                  : createCampaign
                    ? 'Continue to checkout'
                    : 'Pay with Razorpay'}
              </span>
            </button>
          )}
        {checkVisible && (
          <button
            className="button button-secondary"
            type="button"
            disabled={disabled || isBusy}
            onClick={() => void update('check')}
          >
            {checkBusy && (
              <span className={styles.spinner} aria-hidden="true" />
            )}
            <span>{checkBusy ? busyLabel : 'Check payment'}</span>
          </button>
        )}
      </div>
      {error && (
        <div role="alert" className={styles.paymentAlert}>
          <svg
            className={styles.alertIcon}
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="8"
              cy="8"
              r="6.25"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M8 4.75V8.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <circle cx="8" cy="11.25" r="0.85" fill="currentColor" />
          </svg>
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

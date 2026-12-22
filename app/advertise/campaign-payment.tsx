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

export function CampaignPayment({
  campaign,
  createCampaign,
  disabled = false,
  onBusyChange,
}: {
  campaign?: AdCampaignSummary;
  createCampaign?: () => Promise<AdCampaignSummary>;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [result, setResult] = useState<CampaignPaymentResult>();
  const [pending, setPending] = useState<PendingAction>(null);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] =
    useState<CampaignConfirmation['state']>();
  const [paymentPending, setPaymentPending] = useState(false);
  const inFlight = useRef(false);
  const current = result?.campaign ?? campaign;
  const preparation = result?.preparation ?? null;
  const isPreparing = preparation === 'preparing';
  const retryAttempt = result?.retryAttempt ?? undefined;
  const prepareLabel = isPreparing
    ? 'Check checkout status'
    : retryAttempt === undefined
      ? createCampaign
        ? 'Continue to checkout'
        : 'Prepare checkout'
      : 'Retry checkout';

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
        shouldOpen = Boolean(
          createCampaign &&
          prepared.preparation === 'ready' &&
          prepared.campaign.status !== 'funded',
        );
      }
      if (shouldOpen || action === 'check') {
        let callback;
        if (shouldOpen) {
          setPending('pay');
          const Razorpay = await loadRazorpayCheckout();
          setPaymentPending(true);
          // Check provider state after script loading, immediately before opening.
          const checkout = await checkCampaignCheckout(target.id);
          if (checkout.state === 'pending') return;
          callback = await openRazorpayCheckout(Razorpay, checkout.order);
          setPending('check');
        } else {
          setConfirmation(undefined);
        }
        const verified = await checkCampaignPayment(target.id, callback);
        setConfirmation(verified.state);
        setPaymentPending(
          verified.state === 'captured' ||
            (await checkCampaignCheckout(target.id)).state === 'pending',
        );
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
      <p role="status">
        Funded {formatCampaignMoney(current.fundedPaise)} · Spent{' '}
        {formatCampaignMoney(current.spentPaise)} · Remaining{' '}
        {formatCampaignMoney(current.remainingPaise)}
      </p>
    );
  }

  return (
    <div>
      {(current || pending) && (
        <p role="status">
          {pending
            ? paymentStatus(pending, preparation, Boolean(createCampaign))
            : confirmation === 'captured'
              ? 'Payment verified'
              : paymentPending
                ? 'Check payment status before retrying'
                : confirmation === 'failed'
                  ? 'Payment failed'
                  : paymentStatus(
                      pending,
                      preparation,
                      Boolean(createCampaign),
                    )}
        </p>
      )}
      {preparation !== 'ready' && (
        <button
          className={`button ${styles.continueButton}`}
          type="button"
          disabled={disabled || pending !== null}
          onClick={() => void update(isPreparing ? 'status' : 'prepare')}
        >
          {prepareLabel}
        </button>
      )}{' '}
      {preparation === 'ready' &&
        (createCampaign || !current?.checkoutStarted) &&
        !paymentPending && (
          <button
            className={`button ${styles.continueButton}`}
            type="button"
            disabled={disabled || pending !== null}
            onClick={() => void update('pay')}
          >
            {createCampaign ? 'Continue to checkout' : 'Pay with Razorpay'}
          </button>
        )}{' '}
      {(current?.checkoutStarted ||
        paymentPending ||
        preparation === 'ready') &&
        (!createCampaign || pending === null) && (
          <button
            className="button button-secondary"
            type="button"
            disabled={disabled || pending !== null}
            onClick={() => void update('check')}
          >
            Check payment
          </button>
        )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

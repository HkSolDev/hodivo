'use client';

import React, { useState } from 'react';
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
) {
  if (pending === 'prepare') return 'Preparing checkout…';
  if (pending === 'status') return 'Checking checkout status…';
  if (pending === 'check') return 'Checking test payment…';
  if (pending === 'pay') return 'Opening Razorpay Checkout…';
  if (preparation === 'preparing') return 'Preparing checkout';
  if (preparation === 'ready') return 'Checkout ready';
  if (preparation === 'rejected') return 'Checkout could not be prepared';
  return 'Awaiting payment';
}

export function CampaignPayment({ campaign }: { campaign: AdCampaignSummary }) {
  const [result, setResult] = useState<CampaignPaymentResult>();
  const [pending, setPending] = useState<PendingAction>(null);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] =
    useState<CampaignConfirmation['state']>();
  const [paymentPending, setPaymentPending] = useState(false);
  const current = result?.campaign ?? campaign;
  const preparation = result?.preparation ?? null;
  const isPreparing = preparation === 'preparing';
  const retryAttempt = result?.retryAttempt ?? undefined;
  const prepareLabel = isPreparing
    ? 'Check checkout status'
    : retryAttempt === undefined
      ? 'Prepare checkout'
      : 'Retry checkout';

  async function update(action: Exclude<PendingAction, null>) {
    setPending(action);
    setError('');
    try {
      if (action === 'pay') {
        const Razorpay = await loadRazorpayCheckout();
        setPaymentPending(true);
        // Check provider state after script loading, immediately before opening.
        const checkout = await checkCampaignCheckout(campaign.id);
        if (checkout.state === 'pending') return;
        const callback = await openRazorpayCheckout(Razorpay, checkout.order);
        setPending('check');
        const verified = await checkCampaignPayment(campaign.id, callback);
        setConfirmation(verified.state);
        setPaymentPending(
          verified.state === 'captured' ||
            (await checkCampaignCheckout(campaign.id)).state === 'pending',
        );
      } else if (action === 'check') {
        setConfirmation(undefined);
        const verified = await checkCampaignPayment(campaign.id);
        setConfirmation(verified.state);
        setPaymentPending(
          verified.state === 'captured' ||
            (await checkCampaignCheckout(campaign.id)).state === 'pending',
        );
      } else {
        setResult(await prepareCampaignCheckout(campaign.id, retryAttempt));
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Could not check payment.',
      );
    } finally {
      setPending(null);
    }
  }

  if (current.status === 'funded') {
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
      <p role="status">
        {pending
          ? paymentStatus(pending, preparation)
          : confirmation === 'captured'
            ? 'Test payment verified'
            : paymentPending
              ? 'Check payment status before retrying'
              : confirmation === 'failed'
                ? 'Test payment failed'
                : paymentStatus(pending, preparation)}
      </p>
      {preparation !== 'ready' && (
        <button
          className={`button ${styles.continueButton}`}
          type="button"
          disabled={pending !== null}
          onClick={() => void update(isPreparing ? 'status' : 'prepare')}
        >
          {prepareLabel}
        </button>
      )}{' '}
      {preparation === 'ready' &&
        !current.checkoutStarted &&
        !paymentPending && (
          <button
            className={`button ${styles.continueButton}`}
            type="button"
            disabled={pending !== null}
            onClick={() => void update('pay')}
          >
            Pay with Razorpay
          </button>
        )}{' '}
      {(current.checkoutStarted ||
        paymentPending ||
        preparation === 'ready') && (
        <button
          className="button button-secondary"
          type="button"
          disabled={pending !== null}
          onClick={() => void update('check')}
        >
          Check payment
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

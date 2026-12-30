import { prisma } from '../../db.js';
import { renderHodivoNotificationEmail } from '../notification-email-template.js';
import { sendDeliveryWithFallback } from '../notification-provider.js';
import { isAdWalletEnabled } from './campaign-funds.js';

// From contact@, so a reply reaches us.
const FROM = 'Hodivo <contact@hodivo.app>';
const MY_ADS_URL = 'https://hodivo.app/advertise/my-ads';

type Receipt = {
  authUserId: string;
  paymentId: string;
  amountPaise: bigint;
  // Absent when the money went to the ad balance.
  ad?: {
    id: string;
    headline: string;
    deliveryState: string;
  };
};

// The same layout as the job alerts.
function receiptEmail({ amountPaise, paymentId, ad }: Receipt) {
  const amount = `₹${(Number(amountPaise) / 100).toLocaleString('en-IN')}`;
  // Only an admin can bring a rejected ad back, so it must not say "resume".
  const states: Record<string, string> = {
    active: 'which is now running.',
    paused: 'which is paused. Resume it to start showing it.',
    rejected: 'which was not approved and is not running.',
  };
  const content = !ad
    ? {
        subject: `${amount} added to your Hodivo ad balance`,
        headline: 'Money added to your ad balance',
        // A late payment can arrive while the wallet is switched off.
        message: isAdWalletEnabled()
          ? 'It is in your ad balance. Give it to an ad to start showing it.'
          : 'It is saved in your ad balance, which is unavailable right now. Reply to this email and we will help.',
        buttonLabel: isAdWalletEnabled() ? 'Use your balance' : 'See your ads',
        buttonUrl: MY_ADS_URL,
      }
    : {
        subject:
          ad.deliveryState === 'active'
            ? 'Payment received, your Hodivo ad is running'
            : 'Payment received for your Hodivo ad',
        headline:
          ad.deliveryState === 'active'
            ? 'Your ad is running'
            : 'Payment received',
        message: `It is for your ad "${ad.headline}", ${states[ad.deliveryState]}`,
        buttonLabel: 'See your ad',
        buttonUrl: `${MY_ADS_URL}/${ad.id}`,
      };
  const { subject, text, html } = renderHodivoNotificationEmail({
    ...content,
    previewText: `We received your payment of ${amount}.`,
    label: 'Payment received',
    summary: `We received your payment of ${amount}. ${content.message}`,
    facts: [`Payment reference: ${paymentId}`],
    footerReason:
      'You got this because a payment was made from your Hodivo account. For a question or a refund request, reply to this email.',
  });
  return { subject, text, html };
}

// Best effort: the money is already recorded, so a failed email is only logged.
export async function sendPaymentEmail(receipt: Receipt) {
  const failed = (reason: string) =>
    console.warn(
      JSON.stringify({
        event: 'ad_payment_email_failed',
        paymentId: receipt.paymentId,
        reason,
      }),
    );
  try {
    const user = await prisma.authUser.findUnique({
      where: { id: receipt.authUserId },
      select: { email: true },
    });
    if (!user) return;
    const result = await sendDeliveryWithFallback({
      email: {
        deliveryId: `ad-payment:${receipt.paymentId}`,
        from: FROM,
        to: user.email,
        ...receiptEmail(receipt),
      },
      env: process.env,
    });
    if (!result.ok) failed(result.reason);
  } catch (error) {
    failed(error instanceof Error ? error.name : 'unknown');
  }
}

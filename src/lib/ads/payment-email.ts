import { prisma } from '../../db.js';
import { sendDeliveryWithFallback } from '../notification-provider.js';

// Brevo from contact@, so a reply reaches us and the job alerts keep their quota.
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
    deliveryState: 'active' | 'paused' | 'rejected';
  };
};

function receiptText({ amountPaise, paymentId, ad }: Receipt) {
  const amount = `₹${(Number(amountPaise) / 100).toLocaleString('en-IN')}`;
  // Only an admin can bring a rejected ad back, so it must not say "resume".
  const state =
    ad &&
    {
      active: 'which is now running.',
      paused: 'which is paused. Resume it to start showing it.',
      rejected: 'which was not approved and is not running.',
    }[ad.deliveryState];
  const [subject, message, link] = !ad
    ? [
        `${amount} added to your Hodivo ad balance`,
        'It is in your ad balance. Give it to an ad to start showing it.',
        `Use your balance: ${MY_ADS_URL}`,
      ]
    : [
        ad.deliveryState === 'active'
          ? 'Payment received, your Hodivo ad is running'
          : 'Payment received for your Hodivo ad',
        `It is for your ad "${ad.headline}", ${state}`,
        `See your ad: ${MY_ADS_URL}/${ad.id}`,
      ];
  return {
    subject,
    text: [
      'Hello,',
      `We received your payment of ${amount}. ${message}`,
      link,
      `Payment reference: ${paymentId}`,
      'For a question or a refund request, reply to this email.',
      'Hodivo',
    ].join('\n\n'),
  };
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
        ...receiptText(receipt),
      },
      env: process.env,
      order: ['brevo'],
    });
    if (!result.ok) failed(result.reason);
  } catch (error) {
    failed(error instanceof Error ? error.name : 'unknown');
  }
}

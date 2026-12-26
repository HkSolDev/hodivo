'use client';

import type {
  RazorpayCheckoutCallback,
  RazorpayCheckoutOrder,
} from '@/lib/advertise/ad-campaign-client';

interface RazorpayOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: 'INR';
  name: string;
  prefill?: { email?: string };
  handler: (callback: RazorpayCheckoutCallback) => void;
  modal: { ondismiss: () => void };
  retry: { enabled: false };
}

type RazorpayConstructor = new (options: RazorpayOptions) => { open(): void };
let checkoutScript: Promise<RazorpayConstructor> | undefined;

/**
 * Loads Razorpay's `checkout.js` script once per page session, reusing any
 * in-flight promise and clearing the cache on failure so a later retry works.
 */
export function loadRazorpayCheckout() {
  const browser = window as Window & { Razorpay?: RazorpayConstructor };
  if (browser.Razorpay) return Promise.resolve(browser.Razorpay);
  checkoutScript ??= new Promise<RazorpayConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    const timer = window.setTimeout(fail, 10_000);
    function cleanup() {
      window.clearTimeout(timer);
      script.removeEventListener('load', loaded);
      script.removeEventListener('error', fail);
    }
    function fail() {
      cleanup();
      script.remove();
      reject(new Error('Could not load Razorpay Checkout. Try again.'));
    }
    function loaded() {
      if (!browser.Razorpay) return fail();
      cleanup();
      resolve(browser.Razorpay);
    }
    script.addEventListener('error', fail);
    script.addEventListener('load', loaded);
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    checkoutScript = undefined;
    throw error;
  });
  return checkoutScript;
}

/**
 * Opens the Razorpay Checkout modal for a server-prepared order, optionally
 * prefilling the signed-in user's email, and resolves with the callback or
 * `undefined` if dismissed.
 */
export function openRazorpayCheckout(
  Razorpay: RazorpayConstructor,
  order: RazorpayCheckoutOrder,
  prefillEmail?: string,
) {
  const email = prefillEmail?.trim();
  return new Promise<RazorpayCheckoutCallback | undefined>((resolve) => {
    const options: RazorpayOptions = {
      key: order.key,
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      name: 'Hodivo',
      ...(email ? { prefill: { email } } : {}),
      // Callbacks signal a fresh server check and carry no funding authority.
      handler: resolve,
      modal: { ondismiss: () => resolve(undefined) },
      // Route retries through a fresh provider status check outside the modal.
      retry: { enabled: false },
    };
    new Razorpay(options).open();
  });
}

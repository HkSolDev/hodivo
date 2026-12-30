import { createHmac, timingSafeEqual } from 'node:crypto';

const orderIdPattern = /^order_[a-zA-Z0-9]{1,64}$/;
const paymentIdPattern = /^pay_[a-zA-Z0-9]{1,64}$/;

function record(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function canOpenRazorpayCheckout(
  response: unknown,
  orderId: string,
  amount: number,
) {
  const collection = record(response);
  const items = collection?.items;
  // Unknown or incomplete payment history cannot authorize another attempt.
  if (!Array.isArray(items) || collection?.count !== items.length) return false;
  return items.every((item: unknown) => {
    const payment = record(item);
    return (
      typeof payment?.id === 'string' &&
      paymentIdPattern.test(payment.id) &&
      payment.order_id === orderId &&
      payment.amount === amount &&
      payment.currency === 'INR' &&
      payment.status === 'failed'
    );
  });
}

export function findCapturedCampaignPayment(
  response: unknown,
  orderId: string,
  amount: number,
) {
  const items = record(response)?.items;
  if (!Array.isArray(items)) return undefined;
  for (const item of items) {
    const payment = readPayment(item, orderId, amount);
    if (payment?.status === 'captured') return payment.id;
  }
}

export function parseRazorpayWebhook(value: unknown) {
  const webhook = record(value);
  if (typeof webhook?.event !== 'string' || !webhook.event) return null;
  if (webhook.event !== 'payment.captured') return { capture: null };
  const payment = record(record(record(webhook.payload)?.payment)?.entity);
  if (
    typeof payment?.id !== 'string' ||
    !paymentIdPattern.test(payment.id) ||
    typeof payment.order_id !== 'string' ||
    !orderIdPattern.test(payment.order_id)
  )
    return null;
  return { capture: { paymentId: payment.id, orderId: payment.order_id } };
}

export function matchesRazorpaySignature(
  signature: unknown,
  secret: string,
  message: string | Buffer,
) {
  return (
    typeof signature === 'string' &&
    signature.length === 64 &&
    /^[a-fA-F0-9]{64}$/.test(signature) &&
    timingSafeEqual(
      Buffer.from(signature, 'hex'),
      createHmac('sha256', secret).update(message).digest(),
    )
  );
}

export function parseRazorpayCallback(value: unknown) {
  const callback = record(value);
  if (
    typeof callback?.razorpay_order_id !== 'string' ||
    !orderIdPattern.test(callback.razorpay_order_id) ||
    typeof callback.razorpay_payment_id !== 'string' ||
    !paymentIdPattern.test(callback.razorpay_payment_id) ||
    typeof callback.razorpay_signature !== 'string' ||
    callback.razorpay_signature.length !== 64 ||
    !/^[a-fA-F0-9]{64}$/.test(callback.razorpay_signature)
  )
    return null;
  return {
    razorpay_order_id: callback.razorpay_order_id,
    razorpay_payment_id: callback.razorpay_payment_id,
    razorpay_signature: callback.razorpay_signature,
  };
}

// Undefined means no callback was sent (recover by order); null means malformed.
export function parsePaymentConfirmation(body: unknown) {
  const fields = record(body);
  if (body === undefined || (fields && Object.keys(fields).length === 0))
    return undefined;
  return parseRazorpayCallback(body);
}

function readPayment(value: unknown, orderId: string, amount: number) {
  const payment = record(value);
  if (
    typeof payment?.id !== 'string' ||
    !paymentIdPattern.test(payment.id) ||
    payment.order_id !== orderId ||
    payment.amount !== amount ||
    payment.currency !== 'INR'
  )
    return null;
  const status = payment.status;
  if (
    status !== 'created' &&
    status !== 'authorized' &&
    status !== 'failed' &&
    status !== 'refunded' &&
    (status !== 'captured' || payment.amount_refunded !== 0)
  )
    return null;
  return { id: payment.id, status } as const;
}

export class RazorpayRequestError extends Error {
  constructor(readonly status?: number) {
    super('Razorpay request failed');
  }
}

function readOrder(value: unknown, receipt: string, amount: number) {
  const order = record(value);
  if (
    typeof order?.id !== 'string' ||
    !orderIdPattern.test(order.id) ||
    order.receipt !== receipt ||
    order.amount !== amount ||
    order.currency !== 'INR' ||
    (order.status !== 'created' &&
      order.status !== 'attempted' &&
      order.status !== 'paid')
  )
    throw new Error('Unexpected Razorpay order');

  return {
    id: order.id,
    status: order.status,
    attempts: order.attempts,
  } as const;
}

export function razorpayTestClient() {
  const key = process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
  const secret = process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
  if (!key || !/^rzp_test_[a-zA-Z0-9]+$/.test(key) || !secret) return null;
  return razorpayClient(key, secret, 'TEST');
}

export function razorpayLiveWebhook(env: NodeJS.ProcessEnv = process.env) {
  const key = env.HODIVO_RAZORPAY_LIVE_KEY_ID;
  const secret = env.HODIVO_RAZORPAY_LIVE_KEY_SECRET;
  const webhookSecret = env.HODIVO_RAZORPAY_LIVE_WEBHOOK_SECRET;
  if (
    env.NODE_ENV !== 'production' ||
    !key ||
    !/^rzp_live_[a-zA-Z0-9]+$/.test(key) ||
    !secret?.trim() ||
    !webhookSecret?.trim() ||
    secret === webhookSecret ||
    env.HODIVO_RAZORPAY_TEST_WEBHOOK_SECRET === webhookSecret
  )
    return null;

  return { gateway: razorpayClient(key, secret, 'LIVE'), webhookSecret };
}

export function razorpayLivePilot(env: NodeJS.ProcessEnv = process.env) {
  const webhook = razorpayLiveWebhook(env);
  if (!webhook) return null;

  return {
    gateway: webhook.gateway,
    checkoutEnabled: env.HODIVO_RAZORPAY_LIVE_PILOT_CHECKOUT_ENABLED === '1',
  };
}

function razorpayClient(key: string, secret: string, mode: 'TEST' | 'LIVE') {
  async function request(
    path: string,
    body?: object,
    timeoutMs = 8000,
  ): Promise<unknown> {
    const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`,
        'content-type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    }).catch(() => {
      throw new RazorpayRequestError();
    });
    if (!response.ok) throw new RazorpayRequestError(response.status);
    return response.json().catch(() => {
      throw new RazorpayRequestError();
    });
  }

  async function fetchPayment(
    orderId: string,
    amount: number,
    paymentId: string,
    timeoutMs?: number,
  ) {
    if (!paymentIdPattern.test(paymentId)) return null;
    const payment = readPayment(
      await request(`payments/${paymentId}`, undefined, timeoutMs),
      orderId,
      amount,
    );
    return payment?.id === paymentId ? payment : null;
  }

  function fetchOrderPayments(orderId: string) {
    if (!orderIdPattern.test(orderId)) throw new Error('Invalid saved order');
    return request(`orders/${orderId}/payments`);
  }

  return {
    key,
    mode,
    async createOrder(receipt: string, amount: number) {
      return readOrder(
        await request('orders', {
          amount,
          currency: 'INR',
          partial_payment: false,
          receipt,
        }),
        receipt,
        amount,
      );
    },
    async findOrder(receipt: string, amount: number) {
      const query = new URLSearchParams({ receipt, count: '100' });
      const items = record(await request(`orders?${query}`))?.items;
      if (!Array.isArray(items) || items.length > 1)
        throw new Error('Unexpected Razorpay order lookup');

      return items.length === 0 ? null : readOrder(items[0], receipt, amount);
    },
    async verifyPayment(
      orderId: string,
      amount: number,
      callback: NonNullable<ReturnType<typeof parseRazorpayCallback>>,
    ) {
      const paymentId = callback.razorpay_payment_id;
      if (
        callback.razorpay_order_id !== orderId ||
        !paymentIdPattern.test(paymentId)
      )
        return null;
      if (
        !matchesRazorpaySignature(
          callback.razorpay_signature,
          secret,
          `${orderId}|${paymentId}`,
        )
      )
        return null;
      return fetchPayment(orderId, amount, paymentId);
    },
    async fetchWebhookPayment(
      orderId: string,
      amount: number,
      paymentId: string,
    ) {
      // Reserve part of Razorpay's five-second delivery window for the DB commit.
      return fetchPayment(orderId, amount, paymentId, 3000);
    },
    async recoverPayments(orderId: string, amount: number) {
      const collection = record(await fetchOrderPayments(orderId));
      const items = collection?.items;
      if (!Array.isArray(items) || collection?.count !== items.length)
        throw new RazorpayRequestError();
      const ids = new Set<string>();
      return items.flatMap((item: unknown) => {
        const id = record(item)?.id;
        if (typeof id === 'string') {
          if (ids.has(id)) throw new RazorpayRequestError();
          ids.add(id);
        }
        const payment = readPayment(item, orderId, amount);
        return payment ? [payment] : [];
      });
    },
    async canOpenCheckout(orderId: string, receipt: string, amount: number) {
      if (!orderIdPattern.test(orderId)) return false;
      const order = readOrder(
        await request(`orders/${orderId}`),
        receipt,
        amount,
      );
      if (order.id !== orderId || order.status === 'paid') return false;
      if (
        typeof order.attempts !== 'number' ||
        !Number.isSafeInteger(order.attempts) ||
        order.attempts < 0
      )
        return false;
      const payments = await fetchOrderPayments(orderId);
      const count = record(payments)?.count;
      // Two provider snapshots must agree before a new attempt is offered.
      if (
        typeof count !== 'number' ||
        count !== order.attempts ||
        (order.status === 'created' ? count !== 0 : count < 1)
      )
        return false;
      return canOpenRazorpayCheckout(payments, orderId, amount);
    },
  };
}

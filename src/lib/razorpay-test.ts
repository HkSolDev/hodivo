const orderIdPattern = /^order_[a-zA-Z0-9]{1,64}$/;
const paymentIdPattern = /^pay_[a-zA-Z0-9]{1,64}$/;

function record(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function findCapturedCampaignPayment(
  response: unknown,
  orderId: string,
  amount: number,
) {
  const items = record(response)?.items;
  if (!Array.isArray(items)) return undefined;
  for (const item of items) {
    const payment = record(item);
    if (
      payment &&
      typeof payment.id === 'string' &&
      paymentIdPattern.test(payment.id) &&
      payment.order_id === orderId &&
      payment.amount === amount &&
      payment.currency === 'INR' &&
      payment.status === 'captured' &&
      payment.amount_refunded === 0
    )
      return payment.id;
  }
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

  return { id: order.id, status: order.status } as const;
}

export function razorpayTestClient() {
  const key = process.env.HODIVO_RAZORPAY_TEST_KEY_ID;
  const secret = process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET;
  if (!key || !/^rzp_test_[a-zA-Z0-9]+$/.test(key) || !secret) return null;

  async function request(path: string, body?: object): Promise<unknown> {
    const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`,
        'content-type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    }).catch(() => {
      throw new RazorpayRequestError();
    });
    if (!response.ok) throw new RazorpayRequestError(response.status);
    return response.json().catch(() => {
      throw new RazorpayRequestError();
    });
  }

  return {
    key,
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
    async capturedPayment(orderId: string, amount: number) {
      if (!orderIdPattern.test(orderId)) throw new Error('Invalid saved order');
      return findCapturedCampaignPayment(
        await request(`orders/${orderId}/payments`),
        orderId,
        amount,
      );
    },
  };
}

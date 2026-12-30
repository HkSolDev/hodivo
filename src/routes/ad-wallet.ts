import type { FastifyInstance } from 'fastify';
import { MAX_TOPUP_PAISE } from '../../lib/advertise/campaign-budget.js';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { adUuid } from '../lib/ad-artwork.js';
import { paymentGateway } from '../lib/ads/payment-order.js';
import { parseMoneyRequest } from '../lib/ads/wallet-request.js';
import {
  confirmTopup,
  getAdWallet,
  prepareTopup,
} from '../lib/ads/wallet-topup.js';
import {
  parsePaymentConfirmation,
  razorpayLivePilot,
} from '../lib/razorpay-test.js';

export function registerAdWalletRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
) {
  const livePilot = razorpayLivePilot();
  const preHandler = createSessionGuard(auth);
  const writeOptions = { preHandler, onRequest: createOriginGuard(auth) };
  const signIn = { error: 'Sign in to use your ad balance.' };
  const noGateway = { error: 'Razorpay checkout is unavailable.' };
  const failed = { error: 'Could not check payment. Try again.' };

  app.get('/api/ad-wallet', { preHandler }, async (request, reply) => {
    if (!request.authUserId) return reply.code(401).send(signIn);
    return getAdWallet(request.authUserId);
  });

  app.post('/api/ad-wallet/topups', writeOptions, async (request, reply) => {
    if (!request.authUserId) return reply.code(401).send(signIn);
    const input = parseMoneyRequest(
      request.body,
      'amountPaise',
      MAX_TOPUP_PAISE,
    );
    if (!input)
      return reply
        .code(400)
        .send({ error: 'Choose an amount from ₹1 to ₹1,00,000.' });
    const gateway = paymentGateway(livePilot, false);
    if (!gateway) return reply.code(503).send(noGateway);
    try {
      return (
        (await prepareTopup(request.authUserId, input, gateway)) ??
        reply.code(409).send({ error: 'Start a new payment and try again.' })
      );
    } catch {
      request.log.error({ event: 'ad_topup_failed' }, 'Top-up order failed');
      return reply.code(503).send(failed);
    }
  });

  app.post<{ Params: { id: string } }>(
    '/api/ad-wallet/topups/:id/confirm',
    writeOptions,
    async (request, reply) => {
      if (!request.authUserId) return reply.code(401).send(signIn);
      if (!adUuid.test(request.params.id))
        return reply.code(404).send({ error: 'Payment unavailable.' });
      const callback = parsePaymentConfirmation(request.body);
      if (callback === null)
        return reply.code(400).send({ error: 'Invalid payment details.' });
      const gateway = paymentGateway(livePilot, true);
      if (!gateway) return reply.code(503).send(noGateway);
      try {
        const result = await confirmTopup(
          request.authUserId,
          request.params.id,
          gateway,
          callback,
        );
        if (result?.state === 'invalid')
          return reply
            .code(400)
            .send({ error: 'Could not verify this payment.' });
        return (
          result ?? reply.code(404).send({ error: 'Payment unavailable.' })
        );
      } catch {
        request.log.error(
          { event: 'ad_topup_confirm_failed' },
          'Top-up confirmation failed',
        );
        return reply.code(503).send(failed);
      }
    },
  );
}

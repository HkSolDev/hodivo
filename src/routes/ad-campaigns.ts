import type { FastifyInstance } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { adUuid, isLocalAdvertiserEnabled } from '../lib/ad-artwork.js';
import {
  listLocalCampaigns,
  parseCampaignRequest,
  saveLocalCampaign,
} from '../lib/ad-campaign.js';

import {
  campaignCheckoutStatus,
  campaignPayment,
  confirmCampaignPayment,
} from '../lib/ad-campaign-payment.js';
import {
  parseRazorpayCallback,
  razorpayLivePilot,
  razorpayTestClient,
} from '../lib/razorpay-test.js';

function isEmptyPlainObject(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 0
  );
}

export function registerAdCampaignRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
) {
  const livePilot = razorpayLivePilot();
  const checkSession = createSessionGuard(auth);
  const preHandler: typeof checkSession = async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    await checkSession(request, reply);
  };

  app.get('/api/ad-campaigns', { preHandler }, async (request, reply) => {
    if (!request.authUserId)
      return reply.code(401).send({ error: 'Sign in to see your campaigns.' });
    if (!isLocalAdvertiserEnabled() && !livePilot) return [];
    return listLocalCampaigns(request.authUserId);
  });

  app.post(
    '/api/ad-campaigns',
    {
      preHandler,
      onRequest: createOriginGuard(auth),
    },
    async (request, reply) => {
      if (!request.authUserId)
        return reply
          .code(401)
          .send({ error: 'Sign in to save your campaign.' });
      if (!isLocalAdvertiserEnabled() && !livePilot?.checkoutEnabled)
        return reply
          .code(503)
          .send({ error: 'Campaign setup is unavailable.' });
      const input = parseCampaignRequest(request.body);
      if (!input)
        return reply.code(400).send({
          error: 'Choose a valid draft and a budget of at least ₹1.00.',
        });
      try {
        const campaign = await saveLocalCampaign(request.authUserId, input);
        return (
          campaign ??
          reply.code(404).send({ error: 'This draft is unavailable.' })
        );
      } catch {
        request.log.error(
          { event: 'ad_campaign_save_failed' },
          'Campaign save failed',
        );
        return reply
          .code(503)
          .send({ error: 'Could not save your campaign. Try again.' });
      }
    },
  );

  for (const action of ['checkout', 'checkout-status', 'confirm'] as const) {
    app.post<{ Params: { id: string } }>(
      `/api/ad-campaigns/:id/${action}`,
      { preHandler, onRequest: createOriginGuard(auth) },
      async (request, reply) => {
        if (!request.authUserId)
          return reply
            .code(401)
            .send({ error: 'Sign in to fund your campaign.' });
        const gateway = isLocalAdvertiserEnabled()
          ? razorpayTestClient()
          : livePilot && (action === 'confirm' || livePilot.checkoutEnabled)
            ? livePilot.gateway
            : null;
        if (!gateway)
          return reply
            .code(503)
            .send({ error: 'Razorpay checkout is unavailable.' });
        if (!adUuid.test(request.params.id))
          return reply.code(404).send({ error: 'Campaign unavailable.' });
        let retryAttempt: number | undefined;
        if (
          action === 'checkout' &&
          request.body !== undefined &&
          !isEmptyPlainObject(request.body)
        ) {
          const body = request.body;
          if (
            !body ||
            typeof body !== 'object' ||
            Object.keys(body).length !== 1 ||
            !('retryAttempt' in body) ||
            typeof body.retryAttempt !== 'number' ||
            !Number.isInteger(body.retryAttempt) ||
            body.retryAttempt < 1 ||
            body.retryAttempt >= 2_147_483_647
          )
            return reply.code(400).send({ error: 'Invalid checkout retry.' });
          retryAttempt = body.retryAttempt;
        }
        try {
          if (action === 'confirm') {
            const callback =
              request.body === undefined || isEmptyPlainObject(request.body)
                ? undefined
                : parseRazorpayCallback(request.body);
            if (callback === null)
              return reply
                .code(400)
                .send({ error: 'Invalid payment details.' });
            const result = await confirmCampaignPayment(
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
              result ?? reply.code(404).send({ error: 'Campaign unavailable.' })
            );
          }
          const result =
            action === 'checkout-status'
              ? await campaignCheckoutStatus(
                  request.authUserId,
                  request.params.id,
                  gateway,
                )
              : await campaignPayment(
                  request.authUserId,
                  request.params.id,
                  action,
                  gateway,
                  retryAttempt,
                );
          return (
            result ?? reply.code(404).send({ error: 'Campaign unavailable.' })
          );
        } catch {
          return reply
            .code(503)
            .send({ error: 'Could not check payment. Try again.' });
        }
      },
    );
  }
}

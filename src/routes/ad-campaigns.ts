import type { FastifyInstance } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { adUuid, isLocalAdvertiserEnabled } from '../lib/ad-artwork.js';
import {
  getLocalCampaignArtwork,
  getLocalCampaignDetail,
  listLocalCampaigns,
  parseCampaignRequest,
  saveLocalCampaign,
  validAdSizes,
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

// Validates the optional checkout retry body: undefined or `{}` means a fresh
// attempt, `{ retryAttempt: <positive 32-bit int> }` returns that number, and
// any malformed, fractional, or out-of-range value returns null so the route
// responds with 400 before touching Razorpay.
export function parseRetryAttempt(body: unknown): number | undefined | null {
  if (body === undefined || isEmptyPlainObject(body)) return undefined;
  if (
    body === null ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !Object.hasOwn(body, 'retryAttempt') ||
    !('retryAttempt' in body)
  ) {
    return null;
  }
  const value = body.retryAttempt;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value >= 2_147_483_647
  ) {
    return null;
  }
  return value;
}

export function registerAdCampaignRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
) {
  const livePilot = razorpayLivePilot();
  const checkSession = createSessionGuard(auth);
  const preHandler: typeof checkSession = async (request, reply) => {
    await checkSession(request, reply);
    if (!reply.sent) reply.header('cache-control', 'private, no-store');
  };

  app.get('/api/ad-campaigns', { preHandler }, async (request, reply) => {
    if (!request.authUserId)
      return reply.code(401).send({ error: 'Sign in to see your campaigns.' });
    if (!isLocalAdvertiserEnabled() && !livePilot) return [];
    return listLocalCampaigns(request.authUserId);
  });

  app.get<{ Params: { id: string } }>(
    '/api/ad-campaigns/:id',
    { preHandler },
    async (request, reply) => {
      if (!request.authUserId)
        return reply
          .code(401)
          .send({ error: 'Sign in to see your campaigns.' });
      if (!adUuid.test(request.params.id))
        return reply.code(404).send({ error: 'Campaign unavailable.' });
      if (!isLocalAdvertiserEnabled() && !livePilot)
        return reply.code(404).send({ error: 'Campaign unavailable.' });
      const campaign = await getLocalCampaignDetail(
        request.authUserId,
        request.params.id,
      );
      return (
        campaign ?? reply.code(404).send({ error: 'Campaign unavailable.' })
      );
    },
  );

  app.get<{ Params: { id: string; size: string } }>(
    '/api/ad-campaigns/:id/artwork/:size',
    { preHandler },
    async (request, reply) => {
      if (!request.authUserId)
        return reply
          .code(401)
          .send({ error: 'Sign in to see your campaigns.' });
      if (
        !adUuid.test(request.params.id) ||
        !validAdSizes.has(request.params.size)
      )
        return reply.code(404).send({ error: 'Artwork unavailable.' });
      if (!isLocalAdvertiserEnabled() && !livePilot)
        return reply.code(404).send({ error: 'Artwork unavailable.' });
      const buffer = await getLocalCampaignArtwork(
        request.authUserId,
        request.params.id,
        request.params.size,
      );
      if (!buffer)
        return reply.code(404).send({ error: 'Artwork unavailable.' });
      return reply
        .header('content-type', 'image/jpeg')
        .header('x-content-type-options', 'nosniff')
        .header('cache-control', 'private, no-store')
        .send(buffer);
    },
  );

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
        const retryAttempt =
          action === 'checkout' ? parseRetryAttempt(request.body) : undefined;
        if (retryAttempt === null)
          return reply.code(400).send({ error: 'Invalid checkout retry.' });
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

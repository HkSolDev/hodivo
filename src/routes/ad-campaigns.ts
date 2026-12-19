import type { FastifyInstance } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { isLocalAdvertiserEnabled } from '../lib/ad-artwork.js';
import {
  listLocalCampaigns,
  parseCampaignRequest,
  saveLocalCampaign,
} from '../lib/ad-campaign.js';

export function registerAdCampaignRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
) {
  const checkSession = createSessionGuard(auth);
  const preHandler: typeof checkSession = async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    await checkSession(request, reply);
  };

  app.get('/api/ad-campaigns', { preHandler }, async (request, reply) => {
    if (!request.authUserId)
      return reply.code(401).send({ error: 'Sign in to see your campaigns.' });
    if (!isLocalAdvertiserEnabled()) return [];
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
      if (!isLocalAdvertiserEnabled())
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
}

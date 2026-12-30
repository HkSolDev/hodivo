import type { FastifyInstance } from 'fastify';
import { adUuid } from '../lib/ad-artwork.js';
import { getPublicCampaignArtwork, validAdSizes } from '../lib/ad-campaign.js';
import { createRateLimiter } from '../lib/rate-limit.js';
import { visitorIp } from '../lib/visitor-ip.js';

/** Registers public campaign artwork media serving for active direct ads. */
export function registerAdDeliveryMediaRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  // Generous, because one page shows several ads and networks share addresses.
  rateLimit = 300,
) {
  const consumeRateLimit = createRateLimiter();
  app.get<{
    Params: { campaignId: string; size: string };
    Querystring: { v?: unknown };
  }>('/api/ad-delivery/media/:campaignId/:size', async (request, reply) => {
    if (env.HODIVO_DIRECT_ADS_ENABLED !== '1') {
      return reply
        .code(404)
        .header('cache-control', 'no-store')
        .send({ error: 'Not found' });
    }
    const limit = consumeRateLimit(visitorIp(request), rateLimit);
    if (!limit.allowed) {
      return reply
        .code(429)
        .header('cache-control', 'no-store')
        .header('retry-after', String(limit.retryAfter))
        .send({ error: 'Too many requests.' });
    }
    const { campaignId, size } = request.params;
    if (!adUuid.test(campaignId) || !validAdSizes.has(size)) {
      return reply
        .code(404)
        .header('cache-control', 'no-store')
        .send({ error: 'Not found' });
    }
    try {
      const buffer = await getPublicCampaignArtwork(
        campaignId,
        size,
        request.query.v,
      );
      if (!buffer) {
        return reply
          .code(404)
          .header('cache-control', 'no-store')
          .send({ error: 'Not found' });
      }
      return reply
        .header('content-type', 'image/jpeg')
        .header('x-content-type-options', 'nosniff')
        .header('cache-control', 'public, max-age=60')
        .send(buffer);
    } catch {
      request.log.error({ event: 'ad_delivery_media_failed' });
      return reply
        .code(503)
        .header('cache-control', 'no-store')
        .send({ error: 'Media unavailable.' });
    }
  });
}

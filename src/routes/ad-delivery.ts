import type { FastifyInstance } from 'fastify';
import { adUuid } from '../lib/ad-artwork.js';

const placements = [
  'home-job',
  'home-result',
  'home-admit-card',
  'home-bottom',
] as const;
type Placement = (typeof placements)[number];

export function registerAdDeliveryRoutes(
  app: FastifyInstance,
  pilot: {
    nodeEnv?: string;
    campaignId?: string;
    origin?: string;
    place: (campaignId: string, placement: Placement) => Promise<unknown>;
    record: (
      deliveryId: string,
      event: 'view' | 'click',
      campaignId: string,
    ) => Promise<{ outcome: string; destination?: string } | null>;
  },
) {
  const { campaignId, origin, place, record } = pilot;
  if (
    pilot.nodeEnv !== 'development' ||
    !campaignId ||
    !adUuid.test(campaignId) ||
    (origin !== 'http://localhost:8080' && origin !== 'http://127.0.0.1:8080')
  )
    return;

  void app.register((routes, _options, done) => {
    routes.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string' },
      (_request, body, done) =>
        done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
    routes.addHook('onRequest', async (request, reply) => {
      reply.header('cache-control', 'no-store');
      if (request.headers.origin !== origin) return reply.code(403).send();
    });

    routes.post<{ Body: { placement?: Placement } }>(
      '/api/ad-delivery/placements',
      { bodyLimit: 1024 },
      async (request, reply) => {
        const placement = request.body?.placement;
        if (!placement || !placements.includes(placement))
          return reply.code(400).send();
        // Keep advertiser discovery visible even with paid inventory. A promotion never issues a delivery ID.
        if (Math.random() < 0.2) return reply.code(204).send();
        const delivery = await place(campaignId, placement);
        return delivery ?? reply.code(204).send();
      },
    );

    routes.post<{ Body: { ids?: unknown } }>(
      '/api/ad-delivery/views',
      { bodyLimit: 1024 },
      async (request, reply) => {
        const ids = request.body?.ids;
        if (
          !Array.isArray(ids) ||
          ids.length === 0 ||
          ids.length > 10 ||
          !ids.every(
            (id): id is string => typeof id === 'string' && adUuid.test(id),
          )
        )
          return reply.code(400).send();
        const results = [];
        // Process independent transactions in order so one batch cannot deadlock itself.
        for (const id of new Set(ids)) {
          const result = await record(id, 'view', campaignId);
          results.push({
            id,
            status:
              result?.outcome === 'counted' || result?.outcome === 'duplicate'
                ? result.outcome
                : 'rejected',
          });
        }
        return { results };
      },
    );

    routes.post<{ Body: { deliveryId?: unknown } }>(
      '/api/ad-delivery/click',
      { bodyLimit: 1024 },
      async (request, reply) => {
        const id = request.body?.deliveryId;
        if (typeof id !== 'string' || !adUuid.test(id))
          return reply.code(400).send();
        const result = await record(id, 'click', campaignId);
        const destination = result?.destination;
        if (!destination) return reply.code(404).send();
        // Even an unaffordable click still takes the visitor to the campaign destination.
        return reply.redirect(destination, 303);
      },
    );
    done();
  });
}

import type { FastifyInstance } from 'fastify';
import {
  isHodivoDirectPlacement,
  type HodivoDirectPlacement,
} from '../../lib/advertise/ad-placements.js';
import {
  parseAdRotation,
  type AdRotation,
} from '../../lib/advertise/ad-rotation.js';
import { adUuid } from '../lib/ad-artwork.js';
import { createRateLimiter } from '../lib/rate-limit.js';
import { visitorIp } from '../lib/visitor-ip.js';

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

function isAllowedOrigin(
  originHeader: unknown,
  refererHeader: unknown,
  expectedOrigin: string,
): boolean {
  if (originHeader === expectedOrigin) return true;
  if (originHeader === undefined && typeof refererHeader === 'string') {
    const parsed = URL.parse(refererHeader);
    return parsed?.origin === expectedOrigin;
  }
  return false;
}

/** Registers flag-gated multi-campaign direct ad delivery routes. */
export function registerDirectAdDeliveryRoutes(
  app: FastifyInstance,
  options: {
    origin?: string;
    place: (
      placement: HodivoDirectPlacement,
      contextText?: unknown,
      rotation?: AdRotation,
    ) => Promise<unknown>;
    record: (
      deliveryId: string,
      event: 'view' | 'click',
    ) => Promise<{
      outcome: string;
      campaignId?: string;
      deliveryState?: string;
      destination?: string;
    } | null>;
    rateLimits?: { placements?: number; views?: number; click?: number };
  },
) {
  if (!options.origin) return;
  const expectedOrigin = URL.parse(options.origin)?.origin;
  if (!expectedOrigin) return;

  const consumeRateLimit = createRateLimiter();
  const placementsLimit = options.rateLimits?.placements ?? 60;
  const viewsLimit = options.rateLimits?.views ?? 120;
  const clickLimit = options.rateLimits?.click ?? 60;

  void app.register((routes, _options, done) => {
    routes.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string' },
      (_request, body, parseDone) =>
        parseDone(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
    routes.addHook('onRequest', async (request, reply) => {
      reply.header('cache-control', 'no-store');
      if (
        !isAllowedOrigin(
          request.headers.origin,
          request.headers.referer,
          expectedOrigin,
        )
      ) {
        return reply.code(403).send();
      }
    });

    routes.post<{
      Body: {
        placement?: unknown;
        contextText?: unknown;
        rotation?: unknown;
      };
    }>(
      '/api/ad-delivery/placements',
      { bodyLimit: 1024 },
      async (request, reply) => {
        const limit = consumeRateLimit(
          `placements:${visitorIp(request)}`,
          placementsLimit,
        );
        if (!limit.allowed) {
          return reply
            .code(429)
            .header('retry-after', String(limit.retryAfter))
            .send({ error: 'Too many requests.' });
        }

        const placement = request.body?.placement;
        if (
          typeof placement !== 'string' ||
          !isHodivoDirectPlacement(placement)
        )
          return reply.code(400).send();

        const rawContext = request.body?.contextText;
        const contextText =
          typeof rawContext === 'string' ? rawContext.slice(0, 200) : undefined;
        const delivery = await options.place(
          placement,
          contextText,
          parseAdRotation(request.body?.rotation),
        );
        return delivery ?? reply.code(204).send();
      },
    );

    routes.post<{ Body: { ids?: unknown } }>(
      '/api/ad-delivery/views',
      { bodyLimit: 1024 },
      async (request, reply) => {
        const limit = consumeRateLimit(
          `views:${visitorIp(request)}`,
          viewsLimit,
        );
        if (!limit.allowed) {
          return reply
            .code(429)
            .header('retry-after', String(limit.retryAfter))
            .send({ error: 'Too many requests.' });
        }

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
          const result = await options.record(id, 'view');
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
        const limit = consumeRateLimit(
          `click:${visitorIp(request)}`,
          clickLimit,
        );
        if (!limit.allowed) {
          return reply
            .code(429)
            .header('retry-after', String(limit.retryAfter))
            .send({ error: 'Too many requests.' });
        }

        const id = request.body?.deliveryId;
        if (typeof id !== 'string' || !adUuid.test(id))
          return reply.code(400).send();

        const result = await options.record(id, 'click');
        if (result?.deliveryState === 'rejected') {
          request.log.warn(
            {
              event: 'ad_click_rejected',
              deliveryId: id,
              campaignId: result.campaignId,
              status: 410,
              reason: 'campaign_rejected_at_click_time',
            },
            'Blocked click for rejected campaign',
          );
          return reply
            .code(410)
            .send({ error: 'This advertisement is no longer available.' });
        }

        if (!result?.destination) return reply.code(404).send();
        return reply.redirect(result.destination, 303);
      },
    );

    done();
  });
}

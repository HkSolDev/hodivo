import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import { requireOperator } from '../auth/require-operator.js';
import { createOriginGuard } from '../auth/require-session.js';
import { adUuid } from '../lib/ad-artwork.js';
import {
  getAdminCampaignArtwork,
  listAdminAdCampaigns,
  validAdSizes,
} from '../lib/ad-campaign.js';
import { rejectCampaign, restoreCampaign } from '../lib/ad-campaign-state.js';

// Parses a non-negative integer query parameter strictly so partial strings
// or floats are rejected with 400 instead of silently truncated.
function parsePaginationInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number | null {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return parsed;
}

// Registers operator-only ad campaign moderation routes (list, artwork preview,
// reject, and restore).
export function registerAdminAdCampaignRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const operatorGuard = auth
    ? requireOperator(auth, env)
    : async (_request: FastifyRequest, reply: FastifyReply) => {
        reply.header('cache-control', 'no-store, private');
        return reply.code(503).send({
          error: 'Admin ad moderation is temporarily unavailable.',
        });
      };

  const originGuard = createOriginGuard(auth);

  app.get<{ Querystring: { limit?: string; offset?: string } }>(
    '/api/admin/ad-campaigns',
    { preHandler: operatorGuard },
    async (request, reply) => {
      const MAX_OFFSET = 2_147_483_647;
      const limit = parsePaginationInt(request.query.limit, 50, 1, 100);
      const offset = parsePaginationInt(request.query.offset, 0, 0, MAX_OFFSET);
      if (limit === null || offset === null) {
        return reply
          .code(400)
          .send({ error: 'Invalid pagination parameters.' });
      }
      try {
        return await listAdminAdCampaigns(limit, offset);
      } catch {
        request.log.error(
          { event: 'admin_ad_campaigns_list_failed' },
          'Admin ad campaigns list failed',
        );
        return reply
          .code(503)
          .send({ error: 'Could not load campaigns. Try again.' });
      }
    },
  );

  app.get<{
    Params: { id: string; size: string };
    Querystring: { v?: unknown };
  }>(
    '/api/admin/ad-campaigns/:id/artwork/:size',
    { preHandler: operatorGuard },
    async (request, reply) => {
      if (
        !adUuid.test(request.params.id) ||
        !validAdSizes.has(request.params.size)
      ) {
        return reply.code(404).send({ error: 'Artwork unavailable.' });
      }
      const buffer = await getAdminCampaignArtwork(
        request.params.id,
        request.params.size,
        request.query.v,
      );
      if (!buffer) {
        return reply.code(404).send({ error: 'Artwork unavailable.' });
      }
      return reply
        .header('content-type', 'image/jpeg')
        .header('x-content-type-options', 'nosniff')
        .header('cache-control', 'private, no-store')
        .send(buffer);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/ad-campaigns/:id/reject',
    { preHandler: operatorGuard, onRequest: originGuard },
    async (request, reply) => {
      if (!adUuid.test(request.params.id)) {
        return reply.code(404).send({ error: 'Campaign unavailable.' });
      }
      let reason: unknown;
      if (request.body !== undefined) {
        if (
          request.body === null ||
          typeof request.body !== 'object' ||
          Array.isArray(request.body)
        ) {
          return reply.code(400).send({ error: 'Invalid request body.' });
        }
        if ('reason' in request.body) {
          reason = (request.body as Record<string, unknown>).reason;
        }
      }
      try {
        const result = await rejectCampaign(request.params.id, reason);
        if (result.ok) return reply.code(200).send(result.campaign);
        if (result.reason === 'invalid_reason') {
          return reply.code(400).send({
            error: 'Rejection reason must be plain text up to 300 characters.',
          });
        }
        if (result.reason === 'not_found') {
          return reply.code(404).send({ error: 'Campaign unavailable.' });
        }
        if (result.reason === 'conflict') {
          return reply
            .code(409)
            .send({ error: 'Campaign is already rejected.' });
        }
        return reply.code(409).send({ error: 'Could not reject campaign.' });
      } catch {
        request.log.error(
          { event: 'admin_ad_campaign_reject_failed' },
          'Admin ad campaign reject failed',
        );
        return reply
          .code(503)
          .send({ error: 'Could not reject campaign. Try again.' });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/ad-campaigns/:id/restore',
    { preHandler: operatorGuard, onRequest: originGuard },
    async (request, reply) => {
      if (!adUuid.test(request.params.id)) {
        return reply.code(404).send({ error: 'Campaign unavailable.' });
      }
      try {
        const result = await restoreCampaign(request.params.id);
        if (result.ok) return reply.code(200).send(result.campaign);
        if (result.reason === 'not_found') {
          return reply.code(404).send({ error: 'Campaign unavailable.' });
        }
        if (result.reason === 'conflict') {
          return reply
            .code(409)
            .send({ error: 'Only rejected campaigns can be restored.' });
        }
        return reply.code(409).send({ error: 'Could not restore campaign.' });
      } catch {
        request.log.error(
          { event: 'admin_ad_campaign_restore_failed' },
          'Admin ad campaign restore failed',
        );
        return reply
          .code(503)
          .send({ error: 'Could not restore campaign. Try again.' });
      }
    },
  );
}

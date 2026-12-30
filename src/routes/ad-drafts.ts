import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { Prisma } from '../../generated/prisma/index.js';
import { prisma, prismaRead } from '../db.js';
import { publishAdvertiserChanges } from '../lib/ad-replica.js';
import { recordSyncOutbox } from '../lib/sync-outbox.js';
import { parseAdDraft } from '../lib/ad-draft.js';

import {
  AD_DRAFT_LIFETIME_MS,
  hasRecentUpload,
  listAdArtwork,
  readAdDraftArtwork,
  removeAdArtworkRevision,
  writeAdArtwork,
  adUuid,
  getAdDraftCutoff,
  isAdDraftsEnabled,
} from '../lib/ad-artwork.js';

const unavailable = { error: 'This draft is unavailable.' };

function readDetails(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  return value as Record<string, unknown>;
}

function isPrismaUniqueViolation(err: unknown): boolean {
  return (
    err instanceof Error &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2002'
  );
}

export function registerAdDraftRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
) {
  const checkSession = createSessionGuard(auth);
  const preHandler: typeof checkSession = async (request, reply) => {
    await checkSession(request, reply);
    reply.header('cache-control', 'private, no-store');
  };
  const draftsEnabled = isAdDraftsEnabled();

  app.get(
    '/api/ad-drafts/advertiser-status',
    { preHandler },
    async (request, reply) => {
      if (!request.authUserId) return reply.code(401).send(unavailable);
      if (!draftsEnabled) return { isAdvertiser: false };

      const user = await prismaRead.authUser.findUnique({
        where: { id: request.authUserId },
        select: { accountTags: true, _count: { select: { adDrafts: true } } },
      });
      return {
        isAdvertiser:
          !!user &&
          (user.accountTags.includes('ADVERTISER') || user._count.adDrafts > 0),
      };
    },
  );

  app.get('/api/ad-drafts', { preHandler }, async (request, reply) => {
    const authUserId = request.authUserId;
    if (!authUserId) return reply.code(401).send(unavailable);
    if (!draftsEnabled) return reply.code(503).send(unavailable);

    const expired = await prismaRead.adDraft.findMany({
      where: {
        authUserId,
        updatedAt: { lte: getAdDraftCutoff() },
        submittedAt: null,
        artworkRemovedAt: null,
      },
      take: 10,
      select: { draftId: true, updatedAt: true },
    });
    let cleaned = false;
    for (const { draftId, updatedAt } of expired) {
      const cleanupFailed = (err: unknown) =>
        request.log.warn(
          { event: 'ad_draft_cleanup_failed', draftId, err },
          'Draft artwork cleanup left for the daily job',
        );
      // Listed before the claim: if this request stalls, the daily job may finish
      // the draft and its owner may save it again, with new files.
      const files = await listAdArtwork('draft', authUserId, draftId).catch(
        (err: unknown) => {
          cleanupFailed(err);
          return [];
        },
      );
      if (hasRecentUpload(files)) continue;
      let changed = false;
      try {
        changed = await prisma.$transaction(
          async (tx) => {
            const claimed = await tx.adDraft.updateMany({
              where: {
                authUserId,
                draftId,
                updatedAt: { lte: getAdDraftCutoff() },
                submittedAt: null,
                artworkRemovedAt: null,
              },
              data: { artworkRemovedAt: new Date(), updatedAt },
            });
            if (!claimed.count) return false;
            await recordSyncOutbox(tx, 'ADVERTISER', authUserId);
            return true;
          },
          { timeout: 10000 },
        );
      } catch (err) {
        request.log.warn(
          { event: 'ad_draft_cleanup_claim_failed', draftId, err },
          'Draft artwork cleanup claim failed',
        );
        continue;
      }
      if (!changed) continue;
      cleaned = true;
      try {
        for (const { file } of files)
          await removeAdArtworkRevision('draft', authUserId, draftId, file);
      } catch (err) {
        cleanupFailed(err);
      }
    }

    if (cleaned) await publishAdvertiserChanges(authUserId);
    const drafts = await prismaRead.adDraft.findMany({
      where: {
        authUserId,
        // An applied edit is already live on its campaign, not in review.
        creative: { path: ['appliedToCampaign'], equals: Prisma.DbNull },
        OR: [
          { submittedAt: { not: null } },
          { updatedAt: { gt: getAdDraftCutoff() }, artworkRemovedAt: null },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        draftId: true,
        updatedAt: true,
        submittedAt: true,
        creative: true,
      },
    });
    return drafts.map(({ draftId, updatedAt, submittedAt, creative }) => ({
      draftId,
      headline: readDetails(creative)?.headline,
      status: submittedAt ? 'in-review' : 'draft',
      expiresAt: submittedAt
        ? null
        : new Date(updatedAt.getTime() + AD_DRAFT_LIFETIME_MS),
    }));
  });

  app.get<{ Params: { draftId: string } }>(
    '/api/ad-drafts/:draftId',
    { preHandler },
    async (request, reply) => {
      const authUserId = request.authUserId;
      const { draftId } = request.params;
      if (!authUserId) return reply.code(401).send(unavailable);
      if (!draftsEnabled) return reply.code(503).send(unavailable);
      if (!adUuid.test(draftId)) return reply.code(404).send(unavailable);
      const draft = await prismaRead.adDraft.findFirst({
        where: {
          authUserId,
          draftId,
          updatedAt: { gt: getAdDraftCutoff() },
          submittedAt: null,
          artworkRemovedAt: null,
        },
        select: { creative: true },
      });
      const details = readDetails(draft?.creative);
      if (!details) return reply.code(404).send(unavailable);
      const { artworkKey, ...creative } = details;
      delete creative.artwork;
      if (typeof artworkKey !== 'string' || !adUuid.test(artworkKey)) {
        if (creative.format === 'text') return { ...creative, artwork: {} };
        return reply.code(404).send(unavailable);
      }
      try {
        const artwork: unknown = JSON.parse(
          await readAdDraftArtwork(authUserId, draftId, artworkKey),
        );
        return { ...creative, artwork };
      } catch (err) {
        request.log.error(
          { event: 'ad_draft_artwork_read_failed', draftId, err },
          'Failed to read draft artwork',
        );
        return reply.code(503).send(unavailable);
      }
    },
  );

  app.delete<{ Params: { draftId: string } }>(
    '/api/ad-drafts/:draftId',
    { onRequest: createOriginGuard(auth), preHandler },
    async (request, reply) => {
      const authUserId = request.authUserId;
      const { draftId } = request.params;
      if (!authUserId) return reply.code(401).send(unavailable);
      if (!draftsEnabled) return reply.code(503).send(unavailable);
      if (!adUuid.test(draftId)) return reply.code(404).send(unavailable);

      // Keep the expired record so a stale editor cannot recreate the draft. The
      // next list request removes its files, and the daily cleanup the record.
      const deleted = await prisma.$transaction(async (tx) => {
        const result = await tx.adDraft.updateMany({
          where: { authUserId, draftId, submittedAt: null },
          data: { updatedAt: new Date(0) },
        });
        if (result.count) await recordSyncOutbox(tx, 'ADVERTISER', authUserId);
        return result.count;
      });
      if (!deleted) return reply.code(404).send(unavailable);
      await publishAdvertiserChanges(authUserId);
      return reply.code(204).send();
    },
  );

  app.route<{ Params: { draftId: string } }>({
    method: ['PUT', 'POST'],
    url: '/api/ad-drafts/:draftId',
    onRequest: createOriginGuard(auth),
    preHandler,
    handler: async (request, reply) => {
      const authUserId = request.authUserId;
      if (!authUserId) return reply.code(401).send(unavailable);
      if (!draftsEnabled) return reply.code(503).send(unavailable);
      const { draftId } = request.params;
      if (!adUuid.test(draftId))
        return reply.code(400).send({ error: 'Invalid draft ID.' });
      const draft = parseAdDraft(request.body);
      if (!draft)
        return reply
          .code(400)
          .send({ error: 'Check your ad details, card sizes, and artwork.' });

      const submittedAt = request.method === 'POST' ? new Date() : null;
      const { artwork, ...details } = draft;
      const artworkKey = draft.format === 'image' ? randomUUID() : null;
      const cutoff = getAdDraftCutoff();
      const where = { authUserId_draftId: { authUserId, draftId } };

      let current: {
        creative: unknown;
        updatedAt: Date;
        submittedAt: Date | null;
        artworkRemovedAt: Date | null;
      } | null;
      try {
        current = await prisma.adDraft.findUnique({
          where,
          select: {
            creative: true,
            updatedAt: true,
            submittedAt: true,
            artworkRemovedAt: true,
          },
        });
      } catch (err) {
        request.log.error(
          { event: 'ad_draft_save_failed', draftId, artworkKey: null, err },
          'Failed to load ad draft before save',
        );
        return reply
          .code(503)
          .send({ error: 'Could not save your draft. Please try again.' });
      }

      if (current?.submittedAt && submittedAt) {
        const previous = readDetails(current.creative);
        const replay =
          previous &&
          Object.entries(details).every(
            ([key, value]) =>
              JSON.stringify(previous[key]) === JSON.stringify(value),
          );
        if (!replay) return reply.code(404).send(unavailable);
        if (!artworkKey) {
          if (previous.artworkKey !== null)
            return reply.code(404).send(unavailable);
          return { draftId, status: 'in-review' };
        }
        const previousKey = previous.artworkKey;
        if (typeof previousKey !== 'string' || !adUuid.test(previousKey))
          return reply.code(404).send(unavailable);
        let previousArtwork: unknown;
        try {
          previousArtwork = JSON.parse(
            await readAdDraftArtwork(authUserId, draftId, previousKey),
          );
        } catch (err) {
          request.log.error(
            { event: 'ad_draft_replay_read_failed', draftId, err },
            'Failed to read submitted draft artwork for replay',
          );
          return reply.code(503).send(unavailable);
        }
        const stored = readDetails(previousArtwork);
        const artworkMatches =
          !!stored &&
          Object.keys(stored).length === Object.keys(artwork).length &&
          Object.entries(artwork).every(
            ([size, image]) => stored[size] === image,
          );
        if (!artworkMatches) return reply.code(404).send(unavailable);
        return { draftId, status: 'in-review' };
      }

      if (
        current &&
        (current.submittedAt ||
          current.artworkRemovedAt ||
          current.updatedAt <= cutoff)
      ) {
        return reply.code(404).send(unavailable);
      }

      if (artworkKey) {
        try {
          await writeAdArtwork(
            'draft',
            authUserId,
            draftId,
            artworkKey,
            JSON.stringify(artwork),
          );
        } catch (err) {
          request.log.error(
            {
              event: 'ad_draft_artwork_stage_failed',
              draftId,
              artworkKey,
              err,
            },
            'Failed to stage draft artwork',
          );
          return reply
            .code(503)
            .send({ error: 'Could not save your draft. Please try again.' });
        }
      }

      const creative = { ...details, artworkKey };
      let outcome: 'saved' | 'conflict' | 'gone';
      try {
        outcome = await prisma.$transaction(
          async (tx) => {
            if (current) {
              const updated = await tx.adDraft.updateMany({
                where: {
                  authUserId,
                  draftId,
                  AND: [
                    { updatedAt: current.updatedAt },
                    { updatedAt: { gt: getAdDraftCutoff() } },
                  ],
                  submittedAt: null,
                  artworkRemovedAt: null,
                },
                data: { creative, submittedAt },
              });
              if (!updated.count) {
                const latest = await tx.adDraft.findUnique({
                  where,
                  select: {
                    updatedAt: true,
                    submittedAt: true,
                    artworkRemovedAt: true,
                  },
                });
                if (
                  !latest ||
                  latest.submittedAt ||
                  latest.artworkRemovedAt ||
                  latest.updatedAt <= cutoff
                ) {
                  return 'gone';
                }
                return 'conflict';
              }
            } else {
              await tx.adDraft.create({
                data: { authUserId, draftId, creative, submittedAt },
              });
            }
            await tx.authUser.updateMany({
              where: {
                id: authUserId,
                NOT: { accountTags: { has: 'ADVERTISER' } },
              },
              data: { accountTags: { push: 'ADVERTISER' } },
            });
            await recordSyncOutbox(tx, 'ADVERTISER', authUserId);
            return 'saved';
          },
          { timeout: 10000 },
        );
      } catch (err) {
        if (!current && isPrismaUniqueViolation(err)) {
          outcome = 'conflict';
        } else {
          request.log.error(
            { event: 'ad_draft_save_failed', draftId, artworkKey, err },
            'Failed to save ad draft',
          );
          if (artworkKey) {
            try {
              const committed = await prisma.adDraft.findUnique({
                where,
                select: { creative: true },
              });
              const committedKey = readDetails(committed?.creative)?.artworkKey;
              if (committedKey !== artworkKey) {
                try {
                  await removeAdArtworkRevision(
                    'draft',
                    authUserId,
                    draftId,
                    artworkKey,
                  );
                } catch (cleanupErr) {
                  request.log.warn(
                    {
                      event: 'ad_draft_staged_cleanup_failed',
                      draftId,
                      artworkKey,
                      err: cleanupErr,
                    },
                    'Failed to clean up staged draft artwork',
                  );
                }
              }
            } catch {
              // Primary check failed; keep the staged object.
            }
          }
          return reply
            .code(503)
            .send({ error: 'Could not save your draft. Please try again.' });
        }
      }

      if (outcome !== 'saved') {
        if (artworkKey) {
          try {
            await removeAdArtworkRevision(
              'draft',
              authUserId,
              draftId,
              artworkKey,
            );
          } catch (err) {
            request.log.warn(
              {
                event: 'ad_draft_staged_cleanup_failed',
                draftId,
                artworkKey,
                err,
              },
              'Failed to clean up staged draft artwork',
            );
          }
        }
        if (outcome === 'conflict') {
          return reply.code(409).send({
            error: 'This draft was updated elsewhere. Reload and try again.',
          });
        }
        return reply.code(404).send(unavailable);
      }

      await publishAdvertiserChanges(authUserId);
      return { draftId, status: submittedAt ? 'in-review' : 'draft' };
    },
  });
}

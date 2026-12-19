import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppAuth } from '../auth/auth.js';
import {
  createOriginGuard,
  createSessionGuard,
} from '../auth/require-session.js';
import { prisma } from '../db.js';
import { parseAdDraft } from '../lib/ad-draft.js';

const lifetimeMs = 7 * 24 * 60 * 60 * 1000;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const unavailable = { error: 'This draft is unavailable.' };

function draftDirectory(authUserId: string, draftId: string) {
  // shortcut: private local files, configure object storage before production use.
  const owner = createHash('sha256').update(authUserId).digest('hex');
  return join(tmpdir(), 'hodivo-local-ad-artwork', owner, draftId);
}

function cutoff() {
  return new Date(Date.now() - lifetimeMs);
}

function readDetails(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  return value as Record<string, unknown>;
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
  const local =
    process.env.NODE_ENV === 'development' &&
    process.env.HODIVO_LOCAL_AUTH === '1';

  app.get(
    '/api/ad-drafts/advertiser-status',
    { preHandler },
    async (request, reply) => {
      if (!request.authUserId) return reply.code(401).send(unavailable);
      if (!local) return { isAdvertiser: false };

      const user = await prisma.authUser.findUnique({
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
    if (!local) return reply.code(503).send(unavailable);

    const expired = await prisma.adDraft.findMany({
      where: {
        authUserId,
        updatedAt: { lte: cutoff() },
        submittedAt: null,
        artworkRemovedAt: null,
      },
      take: 10,
      select: { draftId: true, updatedAt: true },
    });
    for (const { draftId, updatedAt } of expired) {
      try {
        await prisma.$transaction(async (tx) => {
          const claimed = await tx.adDraft.updateMany({
            where: {
              authUserId,
              draftId,
              updatedAt: { lte: cutoff() },
              submittedAt: null,
              artworkRemovedAt: null,
            },
            data: { artworkRemovedAt: new Date(), updatedAt },
          });
          if (claimed.count)
            await rm(draftDirectory(authUserId, draftId), {
              recursive: true,
              force: true,
            });
        });
      } catch {
        request.log.warn(
          { event: 'ad_draft_cleanup_failed' },
          'Draft artwork cleanup will retry',
        );
      }
    }

    const drafts = await prisma.adDraft.findMany({
      where: {
        authUserId,
        OR: [
          { submittedAt: { not: null } },
          { updatedAt: { gt: cutoff() }, artworkRemovedAt: null },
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
        : new Date(updatedAt.getTime() + lifetimeMs),
    }));
  });

  app.get<{ Params: { draftId: string } }>(
    '/api/ad-drafts/:draftId',
    { preHandler },
    async (request, reply) => {
      const authUserId = request.authUserId;
      const { draftId } = request.params;
      if (!authUserId) return reply.code(401).send(unavailable);
      if (!local) return reply.code(503).send(unavailable);
      if (!uuid.test(draftId)) return reply.code(404).send(unavailable);
      const draft = await prisma.adDraft.findFirst({
        where: {
          authUserId,
          draftId,
          updatedAt: { gt: cutoff() },
          submittedAt: null,
          artworkRemovedAt: null,
        },
        select: { creative: true },
      });
      const details = readDetails(draft?.creative);
      if (!details) return reply.code(404).send(unavailable);
      const { artworkKey, ...creative } = details;
      delete creative.artwork;
      if (typeof artworkKey !== 'string' || !uuid.test(artworkKey)) {
        if (creative.format === 'text') return { ...creative, artwork: {} };
        return reply.code(404).send(unavailable);
      }
      try {
        const artwork: unknown = JSON.parse(
          await readFile(
            join(draftDirectory(authUserId, draftId), artworkKey),
            'utf8',
          ),
        );
        return { ...creative, artwork };
      } catch {
        return reply.code(503).send(unavailable);
      }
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
      if (!local) return reply.code(503).send(unavailable);
      const { draftId } = request.params;
      if (!uuid.test(draftId))
        return reply.code(400).send({ error: 'Invalid draft ID.' });
      const draft = parseAdDraft(request.body);
      if (!draft)
        return reply
          .code(400)
          .send({ error: 'Check your ad details, card sizes, and artwork.' });

      const submittedAt = request.method === 'POST' ? new Date() : null;
      const { artwork, ...details } = draft;
      const artworkKey = draft.format === 'image' ? randomUUID() : null;
      const directory = draftDirectory(authUserId, draftId);
      const artworkPath = artworkKey && join(directory, artworkKey);
      try {
        const saved = await prisma.$transaction(async (tx) => {
          const creative = { ...details, artworkKey };
          const where = { authUserId_draftId: { authUserId, draftId } };
          const current = await tx.adDraft.findUnique({
            where,
            select: {
              creative: true,
              updatedAt: true,
              submittedAt: true,
              artworkRemovedAt: true,
            },
          });
          if (current?.submittedAt && submittedAt) {
            const previous = readDetails(current.creative);
            const replay =
              previous &&
              Object.entries(details).every(
                ([key, value]) =>
                  JSON.stringify(previous[key]) === JSON.stringify(value),
              );
            if (!replay) return false;
            if (!artworkPath) return previous.artworkKey === null;
            const previousKey = previous.artworkKey;
            if (typeof previousKey !== 'string' || !uuid.test(previousKey))
              return false;
            const previousArtwork: unknown = JSON.parse(
              await readFile(join(directory, previousKey), 'utf8'),
            );
            const stored = readDetails(previousArtwork);
            return (
              !!stored &&
              Object.keys(stored).length === Object.keys(artwork).length &&
              Object.entries(artwork).every(
                ([size, image]) => stored[size] === image,
              )
            );
          }
          if (
            current &&
            (current.submittedAt ||
              current.artworkRemovedAt ||
              current.updatedAt <= cutoff())
          )
            return false;
          if (current) {
            const updated = await tx.adDraft.updateMany({
              where: {
                authUserId,
                draftId,
                updatedAt: { gt: cutoff() },
                submittedAt: null,
                artworkRemovedAt: null,
              },
              data: { creative, submittedAt },
            });
            if (!updated.count) return false;
          } else {
            await tx.adDraft.create({
              data: { authUserId, draftId, creative, submittedAt },
            });
          }
          if (artworkPath) {
            await mkdir(directory, { recursive: true, mode: 0o700 });
            await writeFile(artworkPath, JSON.stringify(artwork), {
              flag: 'wx',
              mode: 0o600,
            });
          }
          await tx.authUser.updateMany({
            where: {
              id: authUserId,
              NOT: { accountTags: { has: 'ADVERTISER' } },
            },
            data: { accountTags: { push: 'ADVERTISER' } },
          });
          return true;
        });
        if (!saved) return reply.code(404).send(unavailable);
        return { draftId, status: submittedAt ? 'in-review' : 'draft' };
      } catch {
        // A commit failure can be ambiguous. Expiry cleanup removes the full draft directory.
        request.log.error(
          { event: 'ad_draft_save_failed' },
          'Failed to save ad draft',
        );
        return reply
          .code(503)
          .send({ error: 'Could not save your draft. Please try again.' });
      }
    },
  });
}

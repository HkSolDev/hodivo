// Learning paths and their videos: how the automation sends them, and what it
// already has.
import type { FastifyInstance } from 'fastify';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import { registerBatchRoute } from '../lib/corporate-jobs/batch-route.js';
import { setVideoHidden } from '../lib/corporate-jobs/hide-video.js';
import { parseRoadmap } from '../lib/corporate-jobs/parse-roadmap.js';
import { parseCorporateVideo } from '../lib/corporate-jobs/parse-video.js';
import { refreshVideo } from '../lib/corporate-jobs/refresh-video.js';
import { saveRoadmap } from '../lib/corporate-jobs/save-roadmap.js';
import { publishPendingOutbox } from '../lib/sync-outbox.js';

export function registerCorporatePrepRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv,
) {
  const onRequest = requireIngestToken(env);
  const publish = () =>
    publishPendingOutbox({ env, entityTypes: ['CORPORATE_ROLE'] }).catch(
      () => undefined,
    );

  app.post<{ Body: Record<string, unknown> }>(
    '/api/internal/corporate-roadmaps',
    { schema: { body: { type: 'object' } }, onRequest },
    async (request) => {
      const parsed = parseRoadmap(request.body);
      if (!parsed.ok) return { outcome: 'rejected', errors: parsed.errors };
      const result = await saveRoadmap(prisma, parsed.value);
      if (result.outcome !== 'rejected') await publish();
      return result;
    },
  );

  // Monthly refresh of videos already stored.
  registerBatchRoute(app, env, {
    url: '/api/internal/corporate-videos',
    key: 'videos',
    parse: parseCorporateVideo,
    save: async (video) => refreshVideo(prisma, video),
    entityType: 'CORPORATE_ROLE',
  });

  app.post<{ Body: { youtubeId: string; hidden: boolean } }>(
    '/api/internal/corporate-videos/hide',
    {
      schema: {
        body: {
          type: 'object',
          required: ['youtubeId', 'hidden'],
          additionalProperties: false,
          properties: {
            youtubeId: { type: 'string', pattern: '^[A-Za-z0-9_-]{11}$' },
            hidden: { type: 'boolean' },
          },
        },
      },
      onRequest,
    },
    async (request) => {
      const { youtubeId, hidden } = request.body;
      const count = await setVideoHidden(prisma, youtubeId, hidden);
      await publish();
      return { count };
    },
  );

  // So the automation reuses role names, and knows which roles still need a
  // path and which videos are due a refresh.
  // ponytail: returns everything at once. Page it past a few hundred roles.
  app.get('/api/internal/corporate-roles', { onRequest }, async () => ({
    roles: await prisma.corporateRole.findMany({
      select: {
        field: true,
        name: true,
        stages: {
          where: { retiredAt: null },
          orderBy: { position: 'asc' },
          select: {
            key: true,
            title: true,
            videos: {
              where: { retiredAt: null },
              select: {
                video: { select: { youtubeId: true, refreshedAt: true } },
              },
            },
          },
        },
      },
      orderBy: [{ field: 'asc' }, { name: 'asc' }],
    }),
  }));
}

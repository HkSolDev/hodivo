// Preparation videos: how the automation sends them, and what it already has.
import type { FastifyInstance } from 'fastify';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import { registerBatchRoute } from '../lib/corporate-jobs/batch-route.js';
import { setVideoHidden } from '../lib/corporate-jobs/hide-video.js';
import { parseCorporateVideo } from '../lib/corporate-jobs/parse-video.js';
import { saveCorporateVideo } from '../lib/corporate-jobs/save-video.js';
import { publishPendingOutbox } from '../lib/sync-outbox.js';

export function registerCorporateVideoRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv,
) {
  registerBatchRoute(app, env, {
    url: '/api/internal/corporate-videos',
    key: 'videos',
    parse: parseCorporateVideo,
    save: async (video) => saveCorporateVideo(prisma, video),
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
      onRequest: requireIngestToken(env),
    },
    async (request) => {
      const { youtubeId, hidden } = request.body;
      const count = await setVideoHidden(prisma, youtubeId, hidden);
      await publishPendingOutbox({
        env,
        entityTypes: ['CORPORATE_ROLE'],
      }).catch(() => undefined);
      return { count };
    },
  );

  // So the automation reuses role names, and knows which roles still need
  // videos and which videos are due a refresh.
  // ponytail: returns every role at once. Page it past a few thousand.
  app.get(
    '/api/internal/corporate-roles',
    { onRequest: requireIngestToken(env) },
    async () => ({
      roles: await prisma.corporateRole.findMany({
        select: {
          field: true,
          name: true,
          videos: {
            select: { stage: true, youtubeId: true, refreshedAt: true },
          },
        },
        orderBy: [{ field: 'asc' }, { name: 'asc' }],
      }),
    }),
  );
}

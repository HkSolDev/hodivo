import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ingestTokenVerifier } from '../auth/require-ingest-token.js';
import { prismaRead } from '../db.js';
import { readGovernmentCourse } from '../lib/public-government-prep.js';

export function registerGovernmentPrepRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv,
  database = prismaRead,
) {
  // Drafts stay hidden until published; the ingest token previews them.
  const verify = ingestTokenVerifier(env);
  const visibility = (request: FastifyRequest) =>
    verify?.(request.headers.authorization) ? {} : { published: true };

  app.get('/api/prep/government', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const courses = await database.governmentPrepTrack.findMany({
      where: visibility(request),
      orderBy: { position: 'asc' },
      select: {
        id: true,
        names: true,
        country: true,
        family: true,
        exam: true,
        branch: true,
        level: true,
      },
    });
    return { courses };
  });

  app.get<{ Params: { id: string } }>(
    '/api/prep/government/:id',
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const { id } = request.params;
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
        return reply.code(400).send({ error: 'Invalid course ID.' });
      const course = await readGovernmentCourse(database, {
        id,
        ...visibility(request),
      });
      if (!course) return reply.code(404).send({ error: 'Course not found.' });
      return course;
    },
  );
}

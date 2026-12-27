// Read endpoints for the corporate pages. No sign-in, served from the read copy.
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { prismaRead } from '../db.js';
import { readJob } from '../lib/corporate-jobs/job-detail.js';
import { listFilters, listJobs } from '../lib/corporate-jobs/list-jobs.js';
import { parseJobQuery } from '../lib/corporate-jobs/parse-job-query.js';
import { listRoles, readRolePath } from '../lib/corporate-jobs/role-path.js';
import { idFromRoleSlug } from '../lib/corporate-jobs/role-slug.js';
import { createRateLimiter } from '../lib/rate-limit.js';

const PUBLIC_RATE_LIMIT = 120;

export function registerCorporatePublicRoutes(
  app: FastifyInstance,
  db: PrismaClient = prismaRead,
  maxRequestsPerMinute = PUBLIC_RATE_LIMIT,
) {
  // Short, so an expired or hidden item leaves quickly.
  const cached = (reply: FastifyReply) =>
    reply.header('cache-control', 'public, max-age=60');
  const notFound = (reply: FastifyReply) =>
    reply.code(404).send({ error: 'Not Found' });
  const consumeRateLimit = createRateLimiter();

  void app.register((routes, _options, done) => {
    routes.addHook('onRequest', async (request, reply) => {
      // Missing header means server-side rendering; request.ip is the proxy.
      const header = request.headers['cf-connecting-ip'];
      const visitor = typeof header === 'string' ? header.trim() : '';
      if (!visitor) return;
      const limit = consumeRateLimit(visitor, maxRequestsPerMinute);
      if (!limit.allowed) {
        return reply
          .code(429)
          .header('retry-after', String(limit.retryAfter))
          .send({ error: 'Too many requests.' });
      }
    });

    routes.get('/api/corporate/jobs', async (request, reply) => {
      const { searchParams } = new URL(request.url, 'http://localhost');
      const parsed = parseJobQuery(searchParams);
      if (!parsed.ok) return reply.code(400).send({ error: parsed.error });
      cached(reply);
      return listJobs(db, parsed.query);
    });

    routes.get('/api/corporate/filters', async (_request, reply) => {
      cached(reply);
      return listFilters(db);
    });

    routes.get<{ Params: { slug: string } }>(
      '/api/corporate/jobs/:slug',
      async (request, reply) => {
        const result = await readJob(db, request.params.slug);
        if (result === 'missing') return notFound(reply);
        if (result === 'gone') {
          return reply
            .code(410)
            .send({ error: 'This job is no longer listed.' });
        }
        cached(reply);
        return result;
      },
    );

    routes.get('/api/corporate/roles', async (_request, reply) => {
      cached(reply);
      return { roles: await listRoles(db) };
    });

    routes.get<{ Params: { slug: string } }>(
      '/api/corporate/roles/:slug',
      async (request, reply) => {
        const id = idFromRoleSlug(request.params.slug);
        const role = id && (await readRolePath(db, id));
        if (!role) return notFound(reply);
        cached(reply);
        return role;
      },
    );

    done();
  });
}

import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import { listDigestItems } from './digest-items.js';
import { listDigestUsers } from './digest-users.js';

const DAY_MS = 86_400_000;
const CURSOR_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function registerEmailDigestRoute(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  database: PrismaClient = prisma,
): void {
  // Its own token: this route returns email addresses, which the upload token must not reach.
  const guard = requireIngestToken({
    INGEST_TOKEN: env.DIGEST_TOKEN,
    INGEST_TOKEN_FILE: env.DIGEST_TOKEN_FILE,
  });

  app.get<{ Querystring: { since?: string; cursor?: string } }>(
    '/api/admin/email-digest',
    { onRequest: guard },
    async (request, reply) => {
      const now = new Date();
      const { since: sinceText, cursor } = request.query;
      const since = sinceText
        ? new Date(sinceText)
        : new Date(now.getTime() - 7 * DAY_MS);
      if (
        Number.isNaN(since.getTime()) ||
        since > now ||
        now.getTime() - since.getTime() > 60 * DAY_MS
      ) {
        return reply
          .code(400)
          .send({ error: 'since must be a date within the last 60 days.' });
      }
      if (cursor !== undefined && !CURSOR_RE.test(cursor)) {
        return reply.code(400).send({ error: 'cursor is not valid.' });
      }
      const siteUrl = (env.SITE_URL?.trim() || 'https://hodivo.app').replace(
        /\/+$/,
        '',
      );
      const [items, page] = await Promise.all([
        listDigestItems(database, { since, now, siteUrl }),
        listDigestUsers(database, cursor ?? null),
      ]);
      return reply.send({ items, ...page });
    },
  );
}

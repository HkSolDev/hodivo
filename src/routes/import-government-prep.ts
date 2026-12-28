import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import type { GovernmentPrepFile } from '../lib/government-prep.js';
import {
  catalogueErrors,
  publishCatalogue,
} from '../lib/government-prep-publish.js';

export function registerImportGovernmentPrepRoute(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  database: PrismaClient = prisma,
): void {
  // Script upload of the whole course file, with the ingest token. No preview
  // or removal check: it trusts the caller. Retires with the course file.
  app.post(
    '/api/admin/import-government-prep',
    { onRequest: requireIngestToken(env) },
    async (request, reply) => {
      const errors = catalogueErrors(request.body);
      if (errors.length)
        return reply
          .code(400)
          .send({ error: 'Invalid government preparation catalogue.', errors });
      return reply.send(
        await publishCatalogue(
          database,
          env,
          request.body as GovernmentPrepFile,
        ),
      );
    },
  );
}

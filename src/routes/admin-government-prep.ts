// Operator-only course publishing from the /admin/courses page.
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import type { AppAuth } from '../auth/auth.js';
import { operatorGuardFor } from '../auth/require-operator.js';
import { createOriginGuard } from '../auth/require-session.js';
import { prisma } from '../db.js';
import type { GovernmentPrepFile } from '../lib/government-prep.js';
import {
  catalogueChanges,
  courseSummaries,
  liveCatalogue,
} from '../lib/government-prep-changes.js';
import {
  catalogueErrors,
  publishCatalogue,
} from '../lib/government-prep-publish.js';

// The course file grows with every exam, so it gets more room than other bodies.
const bodyLimit = 5 * 1_048_576;

class UnconfirmedRemoval extends Error {
  constructor(readonly changes: ReturnType<typeof catalogueChanges>) {
    super('unconfirmed removal');
  }
}

export function registerAdminGovernmentPrepRoutes(
  app: FastifyInstance,
  auth: AppAuth | null,
  env: NodeJS.ProcessEnv = process.env,
  database: PrismaClient = prisma,
): void {
  const operatorGuard = operatorGuardFor(
    auth,
    env,
    'Course publishing is unavailable.',
  );
  const post = {
    preHandler: operatorGuard,
    onRequest: createOriginGuard(auth),
    bodyLimit,
  };
  const invalid = (reply: FastifyReply, errors: string[]) =>
    reply.code(400).send({ error: 'The course file has errors.', errors });

  // Live courses with their topic and video counts.
  app.get(
    '/api/admin/government-prep',
    { preHandler: operatorGuard },
    async () => ({
      courses: courseSummaries(await liveCatalogue(database)),
    }),
  );

  // Body: a course file. Returns what it would add and remove; writes nothing.
  app.post(
    '/api/admin/government-prep/preview',
    post,
    async (request, reply) => {
      const errors = catalogueErrors(request.body);
      if (errors.length) return invalid(reply, errors);
      return catalogueChanges(
        await liveCatalogue(database),
        request.body as GovernmentPrepFile,
      );
    },
  );

  // Body: a course file, which replaces every course. 409 with the new list
  // unless ?confirmRemovals matches the removalKey of exactly what is lost.
  app.post<{ Querystring: { confirmRemovals?: string } }>(
    '/api/admin/government-prep',
    post,
    async (request, reply) => {
      const errors = catalogueErrors(request.body);
      if (errors.length) return invalid(reply, errors);
      const file = request.body as GovernmentPrepFile;
      try {
        return await publishCatalogue(database, env, file, async (tx) => {
          const changes = catalogueChanges(await liveCatalogue(tx), file);
          if (
            changes.removes &&
            request.query.confirmRemovals !== changes.removalKey
          )
            throw new UnconfirmedRemoval(changes);
        });
      } catch (error) {
        if (!(error instanceof UnconfirmedRemoval)) throw error;
        return reply.code(409).send({
          error: 'This would remove live content. Check the list and confirm.',
          ...error.changes,
        });
      }
    },
  );
}

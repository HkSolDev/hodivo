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

class PublishRefused extends Error {
  constructor(readonly changes: ReturnType<typeof catalogueChanges>) {
    super('publish refused');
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

  // Body: a course file, which replaces every course. ?version is the one from
  // the preview; removing anything also needs ?confirmRemovals=true. Otherwise
  // 409 with a fresh preview.
  app.post<{ Querystring: { version?: string; confirmRemovals?: string } }>(
    '/api/admin/government-prep',
    post,
    async (request, reply) => {
      const errors = catalogueErrors(request.body);
      if (errors.length) return invalid(reply, errors);
      const file = request.body as GovernmentPrepFile;
      const { version, confirmRemovals } = request.query;
      try {
        return await publishCatalogue(database, env, file, async (tx) => {
          const changes = catalogueChanges(await liveCatalogue(tx), file);
          if (
            changes.version !== version ||
            (changes.removes && confirmRemovals !== 'true')
          )
            throw new PublishRefused(changes);
        });
      } catch (error) {
        if (!(error instanceof PublishRefused)) throw error;
        return reply.code(409).send({
          error:
            'Check the list again: the courses changed, or a removal is unconfirmed.',
          ...error.changes,
        });
      }
    },
  );
}

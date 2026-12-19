import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { requireIngestToken } from '../auth/require-ingest-token.js';
import { prisma } from '../db.js';
import {
  linkPostToRecruitment,
  runIdempotentExamUpdateBatchImport,
} from '../lib/exam-update-importer.js';
import {
  EXAM_UPDATE_KIND_FILTERS,
  getPublicExamUpdateDetail,
  listPublicExamUpdates,
  listPublicExamUpdatesForJob,
} from '../lib/exam-updates-public.js';
import {
  ImportRequestError,
  isRecord,
} from '../lib/researched-jobs-validation.js';
import { publishPendingOutbox } from '../lib/sync-outbox.js';
import type { SyncEvent } from '../lib/sync-queue.js';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const SLUG_SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface ExamUpdatesRouteDeps {
  database?: PrismaClient;
  publishEvents?: (
    events: readonly SyncEvent[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
}

function extractIdempotencyKey(
  headerValue: string | string[] | undefined,
  body: unknown,
): string | null {
  const rawHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const headerKey = typeof rawHeader === 'string' ? rawHeader.trim() : '';
  const bodyKey =
    isRecord(body) && typeof body.idempotencyKey === 'string'
      ? body.idempotencyKey.trim()
      : '';

  if (headerKey && bodyKey && headerKey !== bodyKey) {
    throw new ImportRequestError(
      400,
      'Idempotency-Key header and body.idempotencyKey must match when both are supplied.',
    );
  }

  const key = headerKey || bodyKey;
  if (!key || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    return null;
  }
  return key;
}

function isValidSlug(value: string): boolean {
  return value.length > 0 && value.length <= 128 && SLUG_SEGMENT_RE.test(value);
}

function rejectNonGet(
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply | undefined {
  if (request.method !== 'GET') {
    return reply
      .header('Allow', 'GET')
      .code(405)
      .send({ error: 'Method Not Allowed' });
  }
  return undefined;
}

export function registerExamUpdatesRoutes(
  app: FastifyInstance,
  env: NodeJS.ProcessEnv = process.env,
  readDatabase?: PrismaClient,
  deps?: ExamUpdatesRouteDeps,
): void {
  const tokenGuard = requireIngestToken(env);

  app.post(
    '/api/admin/import-exam-updates',
    { onRequest: tokenGuard },
    async (request, reply) => {
      let idempotencyKey: string | null;
      try {
        idempotencyKey = extractIdempotencyKey(
          request.headers['idempotency-key'],
          request.body,
        );
      } catch (error) {
        if (error instanceof ImportRequestError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      }

      if (!idempotencyKey) {
        return reply.code(400).send({
          error:
            'Idempotency-Key header is required (1-128 chars: letters, digits, ., _, :, -).',
        });
      }

      try {
        const result = await runIdempotentExamUpdateBatchImport({
          idempotencyKey,
          body: request.body,
          database: deps?.database ?? prisma,
          env,
          publishEvents: deps?.publishEvents,
        });
        return reply.code(200).send(result);
      } catch (error) {
        if (error instanceof ImportRequestError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        request.log.error(
          { event: 'import_exam_updates_failed', reason: 'storage_error' },
          'Exam update batch import failed',
        );
        return reply
          .code(500)
          .send({ error: 'Failed to import exam update batch.' });
      }
    },
  );

  app.post(
    '/api/admin/exam-updates/link-post',
    { onRequest: tokenGuard },
    async (request, reply) => {
      const body = request.body;
      if (!isRecord(body) || typeof body.postId !== 'string') {
        return reply.code(400).send({ error: 'postId is required.' });
      }
      const recruitmentId =
        typeof body.recruitmentId === 'string'
          ? body.recruitmentId.trim()
          : undefined;
      const identityKey =
        typeof body.identityKey === 'string'
          ? body.identityKey.trim()
          : undefined;
      if (Boolean(recruitmentId) === Boolean(identityKey)) {
        return reply.code(400).send({
          error: 'Provide exactly one of recruitmentId or identityKey.',
        });
      }
      try {
        const result = await linkPostToRecruitment({
          postId: body.postId,
          recruitmentId,
          identityKey,
          database: deps?.database ?? prisma,
        });
        await publishPendingOutbox({
          database: deps?.database ?? prisma,
          env,
          entityTypes: ['SOURCE', 'RECRUITMENT_UPDATE'],
          publishEvents: deps?.publishEvents,
        }).catch(() => undefined);
        return reply.code(200).send(result);
      } catch (error) {
        if (error instanceof ImportRequestError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        request.log.error(
          { event: 'link_exam_update_post_failed', reason: 'storage_error' },
          'Exam update post linkage failed',
        );
        return reply
          .code(500)
          .send({ error: 'Failed to link the post to the recruitment.' });
      }
    },
  );

  app.all('/api/exam-updates', {
    onRequest: async (request, reply) => rejectNonGet(request, reply),
    handler: async (request, reply) => {
      const url = new URL(request.url, 'http://localhost');
      const q = url.searchParams.get('q') ?? undefined;
      const rawFilter =
        url.searchParams.get('kind') ?? url.searchParams.get('type');
      const filterKey = rawFilter?.trim().toUpperCase() ?? '';
      const kinds = filterKey ? EXAM_UPDATE_KIND_FILTERS[filterKey] : undefined;
      if (filterKey && !kinds) {
        return reply.code(400).send({ error: 'Invalid exam update kind.' });
      }
      const cursor = url.searchParams.get('cursor') || undefined;
      if (cursor && !/^[a-z0-9]{1,128}$/i.test(cursor)) {
        return reply.code(400).send({ error: 'Invalid exam update cursor.' });
      }
      const limitRaw = url.searchParams.get('limit');
      const limit = limitRaw === null ? undefined : Number(limitRaw);
      try {
        const result = await listPublicExamUpdates(
          {
            q,
            kinds,
            limit,
            cursor,
            includeArchived: url.searchParams.get('includeArchived') === 'true',
          },
          readDatabase,
        );
        return reply.code(200).send(result);
      } catch {
        return reply.code(503).send({
          error: 'Exam updates are temporarily unavailable.',
        });
      }
    },
  });

  app.all<{ Params: { slug: string } }>('/api/exam-updates/:slug', {
    onRequest: async (request, reply) => rejectNonGet(request, reply),
    handler: async (request, reply) => {
      const { slug } = request.params;
      if (!isValidSlug(slug)) {
        return reply.code(400).send({ error: 'Invalid exam update slug.' });
      }
      try {
        const result = await getPublicExamUpdateDetail(slug, readDatabase);
        if (!result) return reply.code(404).send({ error: 'Not Found' });
        return reply.code(200).send(result);
      } catch {
        return reply.code(503).send({
          error: 'Exam updates are temporarily unavailable.',
        });
      }
    },
  });

  app.all<{ Params: { slug: string } }>('/api/jobs/:slug/exam-updates', {
    onRequest: async (request, reply) => rejectNonGet(request, reply),
    handler: async (request, reply) => {
      const { slug } = request.params;
      if (!isValidSlug(slug)) {
        return reply.code(400).send({ error: 'Invalid job slug.' });
      }
      try {
        const result = await listPublicExamUpdatesForJob(slug, readDatabase);
        return reply.code(200).send(result);
      } catch {
        return reply.code(503).send({
          error: 'Exam updates are temporarily unavailable.',
        });
      }
    },
  });
}

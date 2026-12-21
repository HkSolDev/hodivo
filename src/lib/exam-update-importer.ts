import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import { ImportRequestError, isRecord } from './researched-jobs-validation.js';
import {
  validateExamUpdateBatch,
  type ValidatedExamUpdate,
} from './exam-update-validation.js';
import {
  publishPendingOutbox,
  recordRecruitmentUpdateSyncOutbox,
  recordSourceSyncOutbox,
} from './sync-outbox.js';
import { recordExamUpdateNotificationOutbox } from './notification-outbox.js';
import type { SyncEvent } from './sync-queue.js';

export interface ImportExamUpdateItemResult {
  itemIndex: number;
  status: 'SUCCEEDED' | 'FAILED';
  action?: 'created' | 'updated' | 'skipped';
  id?: string;
  slug?: string;
  recruitmentId?: string;
  errorCode?: string;
  error?: string;
}

export interface BatchExamUpdateImportResult {
  batchId: string;
  idempotencyKey: string;
  replayed: boolean;
  totalItems: number;
  succeeded: number;
  failed: number;
  items: ImportExamUpdateItemResult[];
}

function canonicalizeForHash(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeForHash);
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const entry = value[key];
      if (entry !== undefined) {
        out[key] = canonicalizeForHash(entry);
      }
    }
    return out;
  }
  return value;
}

export function computeExamUpdatePayloadHash(updates: unknown[]): string {
  const canonical = JSON.stringify(
    canonicalizeForHash({ endpoint: 'import-exam-updates', updates }),
  );
  return createHash('sha256').update(canonical).digest('hex');
}

function isUniqueConstraintError(error: unknown): boolean {
  return isRecord(error) && 'code' in error && error.code === 'P2002';
}

function toItemResult(row: {
  itemIndex: number;
  status: 'SUCCEEDED' | 'FAILED';
  action: string | null;
  sourceId: string | null;
  postId: string | null;
  postName: string | null;
  errorCode: string | null;
  error: string | null;
}): ImportExamUpdateItemResult {
  if (row.status === 'SUCCEEDED') {
    return {
      itemIndex: row.itemIndex,
      status: 'SUCCEEDED',
      action:
        row.action === 'updated'
          ? 'updated'
          : row.action === 'skipped'
            ? 'skipped'
            : 'created',
      ...(row.postId ? { id: row.postId } : {}),
      ...(row.postName ? { slug: row.postName } : {}),
      ...(row.sourceId ? { recruitmentId: row.sourceId } : {}),
    };
  }
  return {
    itemIndex: row.itemIndex,
    status: 'FAILED',
    ...(row.sourceId ? { recruitmentId: row.sourceId } : {}),
    ...(row.postName ? { slug: row.postName } : {}),
    errorCode: row.errorCode ?? 'import_item_failed',
    error: row.error ?? 'Exam update item failed to import.',
  };
}

function formatBatchResponse(
  batchId: string,
  idempotencyKey: string,
  replayed: boolean,
  rows: Array<Parameters<typeof toItemResult>[0]>,
): BatchExamUpdateImportResult {
  const sorted = [...rows].sort((a, b) => a.itemIndex - b.itemIndex);
  const items = sorted.map(toItemResult);
  const succeeded = items.filter((item) => item.status === 'SUCCEEDED').length;
  return {
    batchId,
    idempotencyKey,
    replayed,
    totalItems: items.length,
    succeeded,
    failed: items.length - succeeded,
    items,
  };
}

async function assertLinkedPosts(
  tx: Prisma.TransactionClient,
  recruitmentId: string,
  postIds: string[],
): Promise<void> {
  if (postIds.length === 0) return;
  const posts = await tx.post.findMany({
    where: { id: { in: postIds } },
    select: { id: true, recruitmentId: true },
  });
  if (posts.length !== postIds.length) {
    throw new ImportRequestError(400, 'One or more postIds do not exist.');
  }
  if (posts.some((post) => post.recruitmentId !== recruitmentId)) {
    throw new ImportRequestError(
      400,
      'Linked posts must belong to the same recruitment as the update.',
    );
  }
}

async function assertSupersedes(
  tx: Prisma.TransactionClient,
  recruitmentId: string,
  supersedesUpdateId: string | null,
): Promise<void> {
  if (!supersedesUpdateId) return;
  const target = await tx.recruitmentUpdate.findUnique({
    where: { id: supersedesUpdateId },
    select: { recruitmentId: true },
  });
  if (!target || target.recruitmentId !== recruitmentId) {
    throw new ImportRequestError(
      400,
      'supersedesUpdateId must reference an update in the same recruitment.',
    );
  }
}

function publishedAtFor(
  item: ValidatedExamUpdate,
  existingPublishedAt: Date | null,
): Date | null {
  if (item.status !== 'PUBLISHED') return null;
  return existingPublishedAt ?? new Date();
}

async function processExamUpdateItem(
  database: PrismaClient,
  batchId: string,
  itemIndex: number,
  item: ValidatedExamUpdate,
): Promise<void> {
  try {
    await database.$transaction(async (tx) => {
      const recruitment = await tx.recruitment.upsert({
        where: { identityKey: item.recruitment.identityKey },
        create: {
          identityKey: item.recruitment.identityKey,
          issuerKey: item.recruitment.issuerKey,
          title: item.recruitment.title,
          cycleLabel: item.recruitment.cycleLabel,
          advertisementNumber: item.recruitment.advertisementNumber,
          officialNotificationUrl: item.recruitment.officialNotificationUrl,
        },
        update: {
          issuerKey: item.recruitment.issuerKey,
          title: item.recruitment.title,
          cycleLabel: item.recruitment.cycleLabel,
          ...(item.recruitment.advertisementNumber !== null
            ? { advertisementNumber: item.recruitment.advertisementNumber }
            : {}),
          ...(item.recruitment.officialNotificationUrl !== null
            ? {
                officialNotificationUrl:
                  item.recruitment.officialNotificationUrl,
              }
            : {}),
        },
      });

      const existing = await tx.recruitmentUpdate.findUnique({
        where: {
          recruitmentId_sourceItemKey: {
            recruitmentId: recruitment.id,
            sourceItemKey: item.sourceItemKey,
          },
        },
      });

      await assertLinkedPosts(tx, recruitment.id, item.postIds);
      await assertSupersedes(tx, recruitment.id, item.supersedesUpdateId);

      const publishedAt = publishedAtFor(item, existing?.publishedAt ?? null);
      const shared = {
        kind: item.kind,
        scope: item.scope,
        stage: item.stage,
        title: item.title,
        ...(item.seoTitle !== undefined ? { seoTitle: item.seoTitle } : {}),
        summary: item.summary,
        officialNoticeUrl: item.officialNoticeUrl,
        officialPublishedAt: item.officialPublishedAt,
        verifiedAt: item.verifiedAt,
        status: item.status,
        publishedAt,
        supersedesUpdateId: item.supersedesUpdateId,
        details: item.details,
      };

      const update = existing
        ? await tx.recruitmentUpdate.update({
            where: { id: existing.id },
            data: shared,
          })
        : await tx.recruitmentUpdate.create({
            data: {
              ...shared,
              recruitmentId: recruitment.id,
              slug: item.slug,
              sourceItemKey: item.sourceItemKey,
            },
          });

      await tx.recruitmentUpdatePost.deleteMany({
        where: { updateId: update.id },
      });
      if (item.postIds.length > 0) {
        await tx.recruitmentUpdatePost.createMany({
          data: item.postIds.map((postId) => ({
            updateId: update.id,
            postId,
          })),
          skipDuplicates: true,
        });
      }

      await recordRecruitmentUpdateSyncOutbox(tx, update.id);
      if (
        update.status === 'PUBLISHED' &&
        update.verifiedAt !== null &&
        existing?.status !== 'PUBLISHED'
      ) {
        await recordExamUpdateNotificationOutbox(tx, update.id, update.kind);
      }
      await tx.importJobItem.create({
        data: {
          batchId,
          itemIndex,
          bundleIndex: itemIndex,
          postIndex: null,
          status: 'SUCCEEDED',
          action: existing ? 'updated' : 'created',
          sourceId: recruitment.id,
          postId: update.id,
          postName: update.slug,
        },
      });
    });
  } catch (error) {
    if (error instanceof ImportRequestError) throw error;
    const errorCode = isUniqueConstraintError(error)
      ? 'duplicate_slug'
      : 'persistence_error';
    const message = isUniqueConstraintError(error)
      ? 'slug is already used by another update.'
      : 'Failed to save exam update item.';
    try {
      await database.importJobItem.create({
        data: {
          batchId,
          itemIndex,
          bundleIndex: itemIndex,
          postIndex: null,
          status: 'FAILED',
          sourceId: null,
          postName: item.slug,
          errorCode,
          error: message,
        },
      });
    } catch (createError) {
      if (!isUniqueConstraintError(createError)) throw createError;
    }
  }
}

export interface RunExamUpdateImportOptions {
  idempotencyKey: string;
  body: unknown;
  database?: PrismaClient;
  env?: NodeJS.ProcessEnv;
  publishEvents?: (
    events: readonly SyncEvent[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
}

export async function runIdempotentExamUpdateBatchImport(
  options: RunExamUpdateImportOptions,
): Promise<BatchExamUpdateImportResult> {
  const database = options.database ?? prisma;
  const env = options.env ?? process.env;

  // Validate the whole payload before writing anything.
  const validated = validateExamUpdateBatch(options.body);
  const payloadHash = computeExamUpdatePayloadHash(
    (options.body as { updates: unknown[] }).updates,
  );

  let batch = await database.importJobBatch.findUnique({
    where: { idempotencyKey: options.idempotencyKey },
  });
  if (!batch) {
    try {
      batch = await database.importJobBatch.create({
        data: {
          idempotencyKey: options.idempotencyKey,
          payloadHash,
          totalItems: validated.length,
          status: 'IN_PROGRESS',
        },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      batch = await database.importJobBatch.findUniqueOrThrow({
        where: { idempotencyKey: options.idempotencyKey },
      });
    }
  }

  if (batch.payloadHash !== payloadHash) {
    throw new ImportRequestError(
      409,
      'Idempotency-Key was already used with a different payload.',
    );
  }

  if (batch.status === 'COMPLETED') {
    const saved = await database.importJobItem.findMany({
      where: { batchId: batch.id },
      orderBy: { itemIndex: 'asc' },
    });
    return formatBatchResponse(batch.id, batch.idempotencyKey, true, saved);
  }

  const existingItems = await database.importJobItem.findMany({
    where: { batchId: batch.id },
    orderBy: { itemIndex: 'asc' },
  });
  const completedIndexes = new Set(existingItems.map((row) => row.itemIndex));
  const replayedFromExisting = existingItems.length > 0;

  for (let itemIndex = 0; itemIndex < validated.length; itemIndex += 1) {
    if (completedIndexes.has(itemIndex)) continue;
    await processExamUpdateItem(
      database,
      batch.id,
      itemIndex,
      validated[itemIndex],
    );
  }

  const finalItems = await database.importJobItem.findMany({
    where: { batchId: batch.id },
    orderBy: { itemIndex: 'asc' },
  });

  if (finalItems.length >= validated.length) {
    await database.importJobBatch.updateMany({
      where: { id: batch.id, status: 'IN_PROGRESS' },
      data: { status: 'COMPLETED' },
    });
  }

  // Best-effort delivery; a Redis outage never fails the import.
  await publishPendingOutbox({
    database,
    env,
    entityTypes: ['RECRUITMENT_UPDATE'],
    limit: Math.min(500, Math.max(100, validated.length)),
    publishEvents: options.publishEvents,
  }).catch(() => undefined);

  return formatBatchResponse(
    batch.id,
    batch.idempotencyKey,
    replayedFromExisting,
    finalItems,
  );
}

export interface LinkPostToRecruitmentOptions {
  postId: string;
  recruitmentId?: string;
  identityKey?: string;
  database?: PrismaClient;
}

export async function linkPostToRecruitment(
  options: LinkPostToRecruitmentOptions,
): Promise<{ postId: string; recruitmentId: string }> {
  const database = options.database ?? prisma;
  const postId = options.postId.trim();
  if (!postId) {
    throw new ImportRequestError(400, 'postId is required.');
  }
  const recruitment = options.recruitmentId
    ? await database.recruitment.findUnique({
        where: { id: options.recruitmentId },
        select: { id: true },
      })
    : options.identityKey
      ? await database.recruitment.findUnique({
          where: { identityKey: options.identityKey },
          select: { id: true },
        })
      : null;
  if (!recruitment) {
    throw new ImportRequestError(400, 'Recruitment not found.');
  }

  return database.$transaction(async (tx) => {
    const post = await tx.post.findUnique({
      where: { id: postId },
      select: { id: true, sourceId: true },
    });
    if (!post) {
      throw new ImportRequestError(400, 'Post not found.');
    }

    const staleLinkWhere = {
      postId: post.id,
      update: { is: { recruitmentId: { not: recruitment.id } } },
    } satisfies Prisma.RecruitmentUpdatePostWhereInput;
    const staleLinks = await tx.recruitmentUpdatePost.findMany({
      where: staleLinkWhere,
      select: { updateId: true },
    });
    await tx.recruitmentUpdatePost.deleteMany({ where: staleLinkWhere });
    await tx.post.update({
      where: { id: post.id },
      data: { recruitmentId: recruitment.id },
    });
    await recordSourceSyncOutbox(tx, post.sourceId);
    for (const updateId of new Set(staleLinks.map((row) => row.updateId))) {
      await recordRecruitmentUpdateSyncOutbox(tx, updateId);
    }
    return { postId: post.id, recruitmentId: recruitment.id };
  });
}

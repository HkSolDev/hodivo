import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import 'dotenv/config';
import { createClient } from 'redis';
import { Prisma, type PrismaClient } from '../../generated/prisma/index.js';
import { prisma, prismaRead } from '../db.js';
import {
  notifyJobsRevalidated,
  notifyPapersRevalidated,
} from '../lib/notify-jobs-revalidation.js';
import {
  SYNC_STREAM_KEY,
  type SyncEntityType,
  type SyncEvent,
} from '../lib/sync-queue.js';

export const SYNC_GROUP_NAME = 'hodivo-sync-workers';

const VALID_ENTITY_TYPES = new Set<SyncEntityType>([
  'SOURCE',
  'EXAM_PAPER',
  'RECRUITMENT_UPDATE',
  'TYPING_EXAM_VERSION',
  'TYPING_PASSAGE',
  'TYPING_ATTEMPT',
]);

const MAX_BACKOFF_MS = 30_000;

function toJsonInput(
  value: Prisma.JsonValue | null | undefined,
): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput {
  return value === null || value === undefined ? Prisma.DbNull : value;
}

interface StreamMessageEntry {
  id: string;
  message: Record<string, string>;
}

function extractStreamMessages(response: unknown): StreamMessageEntry[] {
  if (!Array.isArray(response) || response.length === 0) return [];
  const first = response[0] as { messages?: unknown } | null | undefined;
  if (!first || !Array.isArray(first.messages)) return [];
  const entries: StreamMessageEntry[] = [];
  for (const item of first.messages) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as { id?: unknown; message?: unknown };
    if (
      typeof raw.id === 'string' &&
      raw.message &&
      typeof raw.message === 'object' &&
      !Array.isArray(raw.message)
    ) {
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw.message)) {
        if (typeof v === 'string') fields[k] = v;
      }
      entries.push({ id: raw.id, message: fields });
    }
  }
  return entries;
}

export function parseStreamEvent(
  fields: Record<string, string>,
): SyncEvent | null {
  const entityType = fields.entityType as SyncEntityType | undefined;
  const entityId = fields.entityId?.trim();
  if (!entityType || !VALID_ENTITY_TYPES.has(entityType) || !entityId) {
    return null;
  }
  return { entityType, entityId };
}

export async function syncSource(
  sourceId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<{ postIds: string[] }> {
  const source = await master.source.findUnique({
    where: { id: sourceId },
    include: { posts: true },
  });

  if (!source) {
    await slave.$transaction([
      slave.post.deleteMany({ where: { sourceId } }),
      slave.source.deleteMany({ where: { id: sourceId } }),
    ]);
    return { postIds: [] };
  }

  const { posts, ...sourceData } = source;
  const postIds = posts.map((post) => post.id);

  await slave.$transaction(async (tx) => {
    await tx.source.upsert({
      where: { id: source.id },
      create: sourceData,
      update: sourceData,
    });

    for (const post of posts) {
      // Omit ExtractionCandidate FK so internal review drafts stay out of slave-db.
      const row = {
        ...post,
        extractionCandidateId: null,
        candidatePostIndex: null,
        categoryRelaxationRules: toJsonInput(post.categoryRelaxationRules),
        eligibilityRules: toJsonInput(post.eligibilityRules),
        reviewedDetails: toJsonInput(post.reviewedDetails),
      };
      await tx.post.upsert({
        where: { id: post.id },
        create: row,
        update: row,
      });
    }

    await tx.post.deleteMany({
      where: {
        sourceId: source.id,
        ...(postIds.length > 0 ? { id: { notIn: postIds } } : {}),
      },
    });
  });

  return { postIds };
}

export async function syncTypingExamVersion(
  versionId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<void> {
  const version = await master.typingExamVersion.findUnique({
    where: { id: versionId },
    include: { exam: true, passages: true },
  });

  if (!version) {
    await slave.$transaction([
      slave.typingPassage.deleteMany({ where: { examVersionId: versionId } }),
      slave.typingExamVersion.deleteMany({ where: { id: versionId } }),
    ]);
    return;
  }

  const { exam, passages, ...versionData } = version;
  const passageIds = passages.map((passage) => passage.id);

  await slave.$transaction(async (tx) => {
    await tx.typingExam.upsert({
      where: { id: exam.id },
      create: exam,
      update: exam,
    });
    await tx.typingExamVersion.upsert({
      where: { id: version.id },
      create: versionData,
      update: versionData,
    });
    for (const passage of passages) {
      await tx.typingPassage.upsert({
        where: { id: passage.id },
        create: passage,
        update: passage,
      });
    }
    await tx.typingPassage.deleteMany({
      where: {
        examVersionId: version.id,
        ...(passageIds.length > 0 ? { id: { notIn: passageIds } } : {}),
      },
    });
  });
}

export async function syncTypingPassage(
  passageId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<void> {
  const passage = await master.typingPassage.findUnique({
    where: { id: passageId },
    include: { examVersion: { include: { exam: true } } },
  });

  if (!passage) {
    await slave.typingPassage.deleteMany({ where: { id: passageId } });
    return;
  }

  const { examVersion, ...passageData } = passage;
  const { exam, ...versionData } = examVersion;

  await slave.$transaction(async (tx) => {
    await tx.typingExam.upsert({
      where: { id: exam.id },
      create: exam,
      update: exam,
    });
    await tx.typingExamVersion.upsert({
      where: { id: versionData.id },
      create: versionData,
      update: versionData,
    });
    await tx.typingPassage.upsert({
      where: { id: passage.id },
      create: passageData,
      update: passageData,
    });
  });
}

export async function syncTypingAttempt(
  attemptId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<void> {
  const attempt = await master.typingAttempt.findUnique({
    where: { id: attemptId },
    include: {
      authUser: {
        select: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          image: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  });

  if (!attempt) {
    await slave.typingAttempt.deleteMany({ where: { id: attemptId } });
    return;
  }

  const existingPassage = await slave.typingPassage.findUnique({
    where: { id: attempt.passageId },
    select: { id: true },
  });
  if (!existingPassage) {
    await syncTypingPassage(attempt.passageId, master, slave);
  }

  const { authUser, ...attemptData } = attempt;

  await slave.$transaction(async (tx) => {
    await tx.authUser.upsert({
      where: { id: authUser.id },
      create: authUser,
      update: { name: authUser.name, updatedAt: authUser.updatedAt },
    });
    await tx.typingAttempt.upsert({
      where: { id: attempt.id },
      create: attemptData,
      update: attemptData,
    });
  });
}

export async function syncExamPaper(
  paperId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<{ deleted: boolean; examKey: string | null; slug: string | null }> {
  const paper = await master.examPaper.findUnique({
    where: { id: paperId },
  });

  if (!paper) {
    const existing = await slave.examPaper.findUnique({
      where: { id: paperId },
      select: { examKey: true, slug: true },
    });
    await slave.examPaper.deleteMany({ where: { id: paperId } });
    return {
      deleted: Boolean(existing),
      examKey: existing?.examKey ?? null,
      slug: existing?.slug ?? null,
    };
  }

  const row = {
    ...paper,
    previewQuestions: toJsonInput(paper.previewQuestions),
  };

  await slave.$transaction(async (tx) => {
    // Clear any stale row claiming the same (examKey, slug) with a different id before upserting.
    await tx.examPaper.deleteMany({
      where: {
        examKey: paper.examKey,
        slug: paper.slug,
        id: { not: paper.id },
      },
    });
    await tx.examPaper.upsert({
      where: { id: paper.id },
      create: row,
      update: row,
    });
  });

  return {
    deleted: false,
    examKey: paper.examKey,
    slug: paper.slug,
  };
}

export async function syncRecruitmentUpdate(
  updateId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<void> {
  const update = await master.recruitmentUpdate.findUnique({
    where: { id: updateId },
    include: {
      recruitment: true,
      posts: {
        select: {
          postId: true,
          post: { select: { sourceId: true } },
        },
      },
    },
  });

  if (!update) {
    await slave.$transaction([
      slave.recruitmentUpdatePost.deleteMany({ where: { updateId } }),
      slave.recruitmentUpdate.deleteMany({ where: { id: updateId } }),
    ]);
    return;
  }

  // Linked posts must exist in slave-db before the link trigger accepts them.
  const sourceIds = new Set(update.posts.map((link) => link.post.sourceId));
  for (const sourceId of sourceIds) {
    await syncSource(sourceId, master, slave);
  }

  const { recruitment, posts, ...updateData } = update;
  const postIds = posts.map((link) => link.postId);
  const corrections = await master.recruitmentUpdate.findMany({
    where: { supersedesUpdateId: update.id },
    select: { id: true },
  });

  await slave.$transaction(async (tx) => {
    await tx.recruitment.upsert({
      where: { id: recruitment.id },
      create: recruitment,
      update: recruitment,
    });
    const target = updateData.supersedesUpdateId
      ? await tx.recruitmentUpdate.findUnique({
          where: { id: updateData.supersedesUpdateId },
          select: { id: true },
        })
      : null;
    const row = {
      ...updateData,
      supersedesUpdateId: target?.id ?? null,
      details: updateData.details as Prisma.InputJsonValue,
    };
    await tx.recruitmentUpdate.upsert({
      where: { id: update.id },
      create: row,
      update: row,
    });
    if (corrections.length > 0) {
      await tx.recruitmentUpdate.updateMany({
        where: {
          id: { in: corrections.map(({ id }) => id) },
          supersedesUpdateId: null,
        },
        data: { supersedesUpdateId: update.id },
      });
    }
    await tx.recruitmentUpdatePost.deleteMany({
      where: {
        updateId: update.id,
        ...(postIds.length > 0 ? { postId: { notIn: postIds } } : {}),
      },
    });
    for (const postId of postIds) {
      await tx.recruitmentUpdatePost.upsert({
        where: { updateId_postId: { updateId: update.id, postId } },
        create: { updateId: update.id, postId },
        update: {},
      });
    }
  });
}

export async function applySyncEvent(
  event: SyncEvent,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (master === slave) {
    throw new Error('SLAVE_DATABASE_URL must differ from DATABASE_URL.');
  }

  switch (event.entityType) {
    case 'SOURCE': {
      const { postIds } = await syncSource(event.entityId, master, slave);
      await Promise.all(postIds.map((id) => notifyJobsRevalidated(env, id)));
      await notifyJobsRevalidated(env);
      return;
    }
    case 'EXAM_PAPER': {
      const synced = await syncExamPaper(event.entityId, master, slave);
      if (synced.examKey) {
        const linkedPosts = await slave.post.findMany({
          where: { examKey: synced.examKey },
          select: { id: true, slug: true },
        });
        const jobTargets = new Set<string>();
        for (const post of linkedPosts) {
          jobTargets.add(post.id);
          if (post.slug) jobTargets.add(post.slug);
        }
        await Promise.all(
          [...jobTargets].map((target) => notifyJobsRevalidated(env, target)),
        );
      }
      await notifyPapersRevalidated(env, {
        examKey: synced.examKey ?? undefined,
        slug: synced.slug ?? undefined,
      });
      return;
    }
    case 'RECRUITMENT_UPDATE':
      await syncRecruitmentUpdate(event.entityId, master, slave);
      return;
    case 'TYPING_EXAM_VERSION':
      await syncTypingExamVersion(event.entityId, master, slave);
      return;
    case 'TYPING_PASSAGE':
      await syncTypingPassage(event.entityId, master, slave);
      return;
    case 'TYPING_ATTEMPT':
      await syncTypingAttempt(event.entityId, master, slave);
      return;
  }
}

export async function runBackfill(
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{
  sources: number;
  examVersions: number;
  attempts: number;
  examPapers: number;
  recruitmentUpdates: number;
}> {
  if (master === slave) {
    throw new Error('SLAVE_DATABASE_URL must differ from DATABASE_URL.');
  }

  const masterSources = await master.source.findMany({ select: { id: true } });
  const sourceIds = masterSources.map((row) => row.id);
  for (const id of sourceIds) {
    await syncSource(id, master, slave);
  }
  await slave.post.deleteMany({
    where: sourceIds.length > 0 ? { sourceId: { notIn: sourceIds } } : {},
  });
  await slave.source.deleteMany({
    where: sourceIds.length > 0 ? { id: { notIn: sourceIds } } : {},
  });

  const masterPapers = await master.examPaper.findMany({
    select: { id: true },
  });
  const paperIds = masterPapers.map((row) => row.id);
  for (const id of paperIds) {
    await syncExamPaper(id, master, slave);
  }
  await slave.examPaper.deleteMany({
    where: paperIds.length > 0 ? { id: { notIn: paperIds } } : {},
  });

  const masterUpdates = await master.recruitmentUpdate.findMany({
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  const updateIds = masterUpdates.map((row) => row.id);
  for (const id of updateIds) {
    await syncRecruitmentUpdate(id, master, slave);
  }
  await slave.recruitmentUpdate.deleteMany({
    where: updateIds.length > 0 ? { id: { notIn: updateIds } } : {},
  });

  const masterVersions = await master.typingExamVersion.findMany({
    select: { id: true },
  });
  const versionIds = masterVersions.map((row) => row.id);
  for (const id of versionIds) {
    await syncTypingExamVersion(id, master, slave);
  }

  const masterAttempts = await master.typingAttempt.findMany({
    select: { id: true },
  });
  const attemptIds = masterAttempts.map((row) => row.id);
  for (const id of attemptIds) {
    await syncTypingAttempt(id, master, slave);
  }
  await slave.typingAttempt.deleteMany({
    where: attemptIds.length > 0 ? { id: { notIn: attemptIds } } : {},
  });

  await slave.typingPassage.deleteMany({
    where:
      versionIds.length > 0 ? { examVersionId: { notIn: versionIds } } : {},
  });
  await slave.typingExamVersion.deleteMany({
    where: versionIds.length > 0 ? { id: { notIn: versionIds } } : {},
  });

  await notifyJobsRevalidated(env);
  await notifyPapersRevalidated(env);

  return {
    sources: sourceIds.length,
    examVersions: versionIds.length,
    attempts: attemptIds.length,
    examPapers: paperIds.length,
    recruitmentUpdates: updateIds.length,
  };
}

async function ensureConsumerGroup(
  redis: Pick<ReturnType<typeof createClient>, 'xGroupCreate'>,
  group: string,
): Promise<void> {
  try {
    await redis.xGroupCreate(SYNC_STREAM_KEY, group, '0', { MKSTREAM: true });
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('BUSYGROUP')) {
      throw error;
    }
  }
}

async function runWorker(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const redisUrl = env.SYNC_REDIS_URL?.trim() || env.JOBS_REDIS_URL?.trim();
  if (!redisUrl) {
    throw new Error('SYNC_REDIS_URL or JOBS_REDIS_URL is required.');
  }
  if (prisma === prismaRead) {
    throw new Error('SLAVE_DATABASE_URL is required for sync-worker.');
  }

  const redis = createClient({ url: redisUrl });
  redis.on('error', () => {});
  await redis.connect();
  await ensureConsumerGroup(redis, SYNC_GROUP_NAME);

  const consumer = `worker-${process.pid}`;
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  let readPending = true;
  let backoffMs = 1_000;

  console.log(`sync-worker listening on ${SYNC_STREAM_KEY} (${consumer})`);

  try {
    while (!stopping) {
      try {
        const response: unknown = await redis.xReadGroup(
          SYNC_GROUP_NAME,
          consumer,
          { key: SYNC_STREAM_KEY, id: readPending ? '0' : '>' },
          { COUNT: 20, BLOCK: 5_000 },
        );

        const messages = extractStreamMessages(response);
        if (messages.length === 0) {
          if (readPending) readPending = false;
          backoffMs = 1_000;
          continue;
        }

        for (const entry of messages) {
          if (stopping) break;
          const event = parseStreamEvent(entry.message);
          if (event) {
            await applySyncEvent(event, prisma, prismaRead, env);
          }
          await redis.xAck(SYNC_STREAM_KEY, SYNC_GROUP_NAME, entry.id);
        }
        backoffMs = 1_000;
      } catch (error) {
        if (stopping) break;
        const message =
          error instanceof Error ? error.message : 'sync-worker cycle failed';
        if (message.includes('NOGROUP')) {
          await ensureConsumerGroup(redis, SYNC_GROUP_NAME).catch(() => {});
          continue;
        }
        console.error(
          `sync-worker error (retrying in ${backoffMs}ms): ${message}`,
        );
        await delay(backoffMs);
        backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
      }
    }
  } finally {
    await redis.quit().catch(() => redis.destroy());
    await Promise.allSettled([prisma.$disconnect(), prismaRead.$disconnect()]);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const backfill = process.argv.includes('--backfill');
  if (backfill) {
    runBackfill()
      .then((counts) => {
        console.log('backfill complete:', JSON.stringify(counts));
      })
      .catch((error) => {
        console.error(
          'backfill failed:',
          error instanceof Error ? error.message : 'unknown error',
        );
        process.exitCode = 1;
      })
      .finally(() =>
        Promise.allSettled([prisma.$disconnect(), prismaRead.$disconnect()]),
      );
  } else {
    runWorker().catch((error) => {
      console.error(
        'sync-worker exited:',
        error instanceof Error ? error.message : 'unknown error',
      );
      process.exitCode = 1;
    });
  }
}

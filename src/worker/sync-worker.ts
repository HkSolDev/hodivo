import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import 'dotenv/config';
import { createClient } from 'redis';
import { Prisma, type PrismaClient } from '../../generated/prisma/index.js';
import type { NotificationOutboxEvent } from '../../generated/prisma/index.js';
import { prisma, prismaRead } from '../db.js';
import { syncAdvertiser } from '../lib/ad-replica.js';
import { syncCorporateCompany } from '../lib/corporate-jobs/sync-company.js';
import { syncCorporateRole } from '../lib/corporate-jobs/sync-role.js';
import { syncPrepProgress } from '../lib/prep-progress.js';
import { syncGovernmentPrep } from '../lib/government-prep.js';
import { USER_JOB_TRACKING_CHECKPOINT_KEY } from '../lib/notification-db.js';
import {
  getNotificationExpiryCutoff,
  publishPendingNotificationOutbox,
} from '../lib/notification-outbox.js';
import {
  notifyCorporateRevalidated,
  notifyExamUpdatesRevalidated,
  notifyJobsRevalidated,
  notifyMockTestsRevalidated,
  notifyPapersRevalidated,
} from '../lib/notify-jobs-revalidation.js';
import {
  SYNC_STREAM_KEY,
  type SyncEntityType,
  type SyncEvent,
} from '../lib/sync-queue.js';
import { readStudyBooks, writeStudyBooks } from './sync-study-books.js';
import {
  backfillMockAi,
  syncMockChatMessage,
  syncMockExplanation,
} from './sync-mock-ai.js';

export const SYNC_GROUP_NAME = 'hodivo-sync-workers';
export const DEFAULT_SYNC_RECLAIM_IDLE_MS = 30_000;

const VALID_ENTITY_TYPES = new Set<SyncEntityType>([
  'SOURCE',
  'EXAM_PAPER',
  'RECRUITMENT_UPDATE',
  'MOCK_TEST_SET',
  'MOCK_TEST_ATTEMPT',
  'USER_JOB_TRACKING',
  'ADVERTISER',
  'CORPORATE_COMPANY',
  'CORPORATE_ROLE',
  'PREP_PROGRESS',
  'GOVERNMENT_PREP',
  'TYPING_EXAM_VERSION',
  'TYPING_PASSAGE',
  'TYPING_ATTEMPT',
  'MOCK_EXPLANATION',
  'MOCK_CHAT',
]);

const MAX_BACKOFF_MS = 30_000;

function toJsonInput(
  value: Prisma.JsonValue | null | undefined,
): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput {
  return value === null || value === undefined ? Prisma.DbNull : value;
}

type MasterSnapshotClient = Pick<
  PrismaClient,
  | 'source'
  | 'recruitment'
  | 'postStudyRecommendation'
  | 'examPaper'
  | 'recruitmentUpdate'
  | 'mockTestSet'
  | 'mockTestExam'
  | 'examRuleVersion'
  | 'mockQuestion'
  | 'authUser'
  | 'savedJob'
  | 'appliedJob'
  | 'syncOutbox'
  | 'notificationOutboxEvent'
>;

async function readMasterSnapshot<T>(
  master: PrismaClient,
  fn: (tx: MasterSnapshotClient) => Promise<T>,
): Promise<T> {
  if (typeof master.$transaction === 'function') {
    return master.$transaction(
      (tx) => fn(tx as unknown as MasterSnapshotClient),
      { isolationLevel: 'RepeatableRead', maxWait: 15_000 },
    );
  }
  return fn(master);
}

async function computeUserTrackingCheckpoint(
  master: PrismaClient,
  candidateDate: Date = new Date(),
): Promise<Date> {
  const oldestPending = master.syncOutbox
    ? await master.syncOutbox.findFirst({
        where: { entityType: 'USER_JOB_TRACKING', appliedToSlaveAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { createdAt: true },
      })
    : null;
  return oldestPending
    ? new Date(oldestPending.createdAt.getTime() - 1)
    : candidateDate;
}

async function upsertLocalUserTrackingCheckpoint(
  tx: Prisma.TransactionClient,
  syncedThrough: Date,
): Promise<void> {
  if (!tx.localSyncCheckpoint) return;
  const existing = await tx.localSyncCheckpoint.findUnique({
    where: { key: USER_JOB_TRACKING_CHECKPOINT_KEY },
    select: { syncedThrough: true },
  });
  const next =
    existing && existing.syncedThrough.getTime() > syncedThrough.getTime()
      ? existing.syncedThrough
      : syncedThrough;
  await tx.localSyncCheckpoint.upsert({
    where: { key: USER_JOB_TRACKING_CHECKPOINT_KEY },
    create: { key: USER_JOB_TRACKING_CHECKPOINT_KEY, syncedThrough: next },
    update: { syncedThrough: next },
  });
}

async function flushPendingUserJobTracking(
  master: PrismaClient,
  slave: PrismaClient,
  upToDate?: Date,
): Promise<void> {
  if (!master.syncOutbox) return;
  const pending = await master.syncOutbox.findMany({
    where: {
      entityType: 'USER_JOB_TRACKING',
      appliedToSlaveAt: null,
      ...(upToDate ? { createdAt: { lte: upToDate } } : {}),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { entityId: true },
  });
  const userIds = [...new Set(pending.map((row) => row.entityId))];
  for (const userId of userIds) {
    await syncUserJobTracking(userId, master, slave);
  }
}

async function copyNotificationOutboxEventsInTx(
  tx: Prisma.TransactionClient,
  events: readonly NotificationOutboxEvent[],
): Promise<void> {
  if (!tx.notificationOutboxEvent) return;
  for (const ev of events) {
    await tx.notificationOutboxEvent.upsert({
      where: { id: ev.id },
      create: {
        id: ev.id,
        postId: ev.postId,
        paperId: ev.paperId,
        noticeId: ev.noticeId,
        eventType: ev.eventType,
        dedupeKey: ev.dedupeKey,
        status: 'PENDING',
        createdAt: ev.createdAt,
      },
      update: {
        postId: ev.postId,
        paperId: ev.paperId,
        noticeId: ev.noticeId,
      },
    });
  }
}

async function markMasterNotificationEventsTransferred(
  master: PrismaClient,
  events: readonly NotificationOutboxEvent[],
): Promise<void> {
  if (events.length === 0 || !master.notificationOutboxEvent) return;
  await master.notificationOutboxEvent.updateMany({
    where: {
      id: { in: events.map((ev) => ev.id) },
      transferredToSlaveAt: null,
    },
    data: { transferredToSlaveAt: new Date() },
  });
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

async function handoffNotificationEvents(
  master: PrismaClient,
  slave: PrismaClient,
  events: readonly NotificationOutboxEvent[],
): Promise<void> {
  if (events.length === 0) return;
  const maxCreatedAt = events[events.length - 1].createdAt;
  await flushPendingUserJobTracking(master, slave, maxCreatedAt);
  const checkpointDate = await computeUserTrackingCheckpoint(
    master,
    maxCreatedAt,
  );
  await slave.$transaction(async (tx) => {
    await copyNotificationOutboxEventsInTx(tx, events);
    await upsertLocalUserTrackingCheckpoint(tx, checkpointDate);
  });
  await markMasterNotificationEventsTransferred(master, events);
}

export async function syncSourceContent(
  sourceId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<{ postIds: string[]; masterEvents: NotificationOutboxEvent[] }> {
  const snapshot = await readMasterSnapshot(master, async (tx) => {
    const source = await tx.source.findUnique({
      where: { id: sourceId },
      include: { posts: true },
    });
    if (!source) {
      return {
        source: null,
        recruitments: [],
        studyBooks: [],
        masterEvents: [] as NotificationOutboxEvent[],
      };
    }
    const postIds = source.posts.map((post) => post.id);
    const studyBooks = await readStudyBooks(tx, postIds);
    const recruitmentIds = [
      ...new Set(
        source.posts
          .map((post) => post.recruitmentId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const recruitments =
      recruitmentIds.length > 0 && tx.recruitment
        ? await tx.recruitment.findMany({
            where: { id: { in: recruitmentIds } },
          })
        : [];
    const masterEvents =
      postIds.length > 0 && tx.notificationOutboxEvent
        ? await tx.notificationOutboxEvent.findMany({
            where: {
              postId: { in: postIds },
              createdAt: { gt: getNotificationExpiryCutoff() },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
        : [];
    return { source, recruitments, studyBooks, masterEvents };
  });

  const { source, recruitments, studyBooks, masterEvents } = snapshot;
  if (!source) {
    await slave.$transaction([
      slave.post.deleteMany({ where: { sourceId } }),
      slave.source.deleteMany({ where: { id: sourceId } }),
    ]);
    return { postIds: [], masterEvents: [] };
  }

  const { posts, ...sourceData } = source;
  const postIds = posts.map((post) => post.id);

  await slave.$transaction(async (tx) => {
    await tx.source.upsert({
      where: { id: source.id },
      create: sourceData,
      update: sourceData,
    });

    for (const recruitment of recruitments) {
      await tx.recruitment.upsert({
        where: { id: recruitment.id },
        create: recruitment,
        update: recruitment,
      });
    }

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

    await writeStudyBooks(tx, postIds, studyBooks);

    await tx.post.deleteMany({
      where: {
        sourceId: source.id,
        ...(postIds.length > 0 ? { id: { notIn: postIds } } : {}),
      },
    });
  });

  return { postIds, masterEvents };
}

export async function syncSource(
  sourceId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<{ postIds: string[] }> {
  const { postIds, masterEvents } = await syncSourceContent(
    sourceId,
    master,
    slave,
  );
  await handoffNotificationEvents(master, slave, masterEvents);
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
  const { paper, masterEvents } = await readMasterSnapshot(
    master,
    async (tx) => {
      const paper = await tx.examPaper.findUnique({
        where: { id: paperId },
        include: { job: { select: { sourceId: true } } },
      });
      if (!paper) {
        return { paper: null, masterEvents: [] as NotificationOutboxEvent[] };
      }
      const masterEvents = tx.notificationOutboxEvent
        ? await tx.notificationOutboxEvent.findMany({
            where: {
              paperId: paper.id,
              createdAt: { gt: getNotificationExpiryCutoff() },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
        : [];
      return { paper, masterEvents };
    },
  );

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

  const { job, ...paperData } = paper;
  if (
    job &&
    paper.jobId &&
    !(await slave.post.findUnique({
      where: { id: paper.jobId },
      select: { id: true },
    }))
  ) {
    await syncSourceContent(job.sourceId, master, slave);
  }

  const row = {
    ...paperData,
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

  await handoffNotificationEvents(master, slave, masterEvents);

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
): Promise<{ slug: string | null; postIds: string[] }> {
  const { update, corrections, masterEvents } = await readMasterSnapshot(
    master,
    async (tx) => {
      const update = await tx.recruitmentUpdate.findUnique({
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
        return {
          update: null,
          corrections: [] as Array<{ id: string }>,
          masterEvents: [] as NotificationOutboxEvent[],
        };
      }
      const corrections = await tx.recruitmentUpdate.findMany({
        where: { supersedesUpdateId: update.id },
        select: { id: true },
      });
      const masterEvents = tx.notificationOutboxEvent
        ? await tx.notificationOutboxEvent.findMany({
            where: {
              noticeId: update.id,
              createdAt: { gt: getNotificationExpiryCutoff() },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
        : [];
      return { update, corrections, masterEvents };
    },
  );

  if (!update) {
    const existing = await slave.recruitmentUpdate.findUnique({
      where: { id: updateId },
      select: { slug: true },
    });
    await slave.$transaction([
      slave.recruitmentUpdatePost.deleteMany({ where: { updateId } }),
      slave.recruitmentUpdate.deleteMany({ where: { id: updateId } }),
    ]);
    return { slug: existing?.slug ?? null, postIds: [] };
  }

  // Linked posts must exist in slave-db before the link trigger accepts them.
  const sourceIds = new Set(update.posts.map((link) => link.post.sourceId));
  for (const sourceId of sourceIds) {
    await syncSourceContent(sourceId, master, slave);
  }

  const { recruitment, posts, ...updateData } = update;
  const postIds = posts.map((link) => link.postId);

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

  await handoffNotificationEvents(master, slave, masterEvents);
  return { slug: update.slug, postIds };
}

export async function syncMockTestSet(
  setId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<{ examKey: string | null; setSlug: string | null }> {
  const { set, exam, rule, questions } = await readMasterSnapshot(
    master,
    async (tx) => {
      const set = await tx.mockTestSet.findUnique({ where: { id: setId } });
      if (!set) {
        return { set: null, exam: null, rule: null, questions: [] };
      }
      const exam = await tx.mockTestExam.findUnique({
        where: { examKey: set.examKey },
      });
      const rule = set.ruleVersionId
        ? await tx.examRuleVersion.findUnique({
            where: { id: set.ruleVersionId },
          })
        : null;
      const questionIds = Array.isArray(set.questionIds)
        ? set.questionIds.filter((id): id is string => typeof id === 'string')
        : [];
      const questions =
        questionIds.length > 0
          ? await tx.mockQuestion.findMany({
              where: { id: { in: questionIds } },
            })
          : [];
      return { set, exam, rule, questions };
    },
  );

  if (!set) {
    const existing = await slave.mockTestSet.findUnique({
      where: { id: setId },
      select: { examKey: true, setSlug: true },
    });
    await slave.mockTestSet.deleteMany({ where: { id: setId } });
    return {
      examKey: existing?.examKey ?? null,
      setSlug: existing?.setSlug ?? null,
    };
  }

  await slave.$transaction(async (tx) => {
    if (rule) {
      const ruleRow = {
        ...rule,
        coveredCycles: rule.coveredCycles as Prisma.InputJsonValue,
        officialSources: rule.officialSources as Prisma.InputJsonValue,
        config: rule.config as Prisma.InputJsonValue,
      };
      await tx.examRuleVersion.upsert({
        where: { id: rule.id },
        create: ruleRow,
        update: ruleRow,
      });
    }
    for (const q of questions) {
      const qRow = {
        ...q,
        options: q.options as Prisma.InputJsonValue,
        translations: toJsonInput(q.translations),
      };
      await tx.mockQuestion.upsert({
        where: { id: q.id },
        create: qRow,
        update: qRow,
      });
    }
    if (exam) {
      const examRow = {
        ...exam,
        blockSubjects: toJsonInput(exam.blockSubjects),
      };
      await tx.mockTestExam.upsert({
        where: { examKey: exam.examKey },
        create: examRow,
        update: examRow,
      });
    }
    const setRow = {
      ...set,
      questionIds: set.questionIds as Prisma.InputJsonValue,
      paper: toJsonInput(set.paper),
    };
    await tx.mockTestSet.upsert({
      where: { id: set.id },
      create: setRow,
      update: setRow,
    });
  });

  return { examKey: set.examKey, setSlug: set.setSlug };
}

export async function syncMockTestAttempt(
  attemptId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<void> {
  if (master === slave) {
    throw new Error('SLAVE_DATABASE_URL must differ from DATABASE_URL.');
  }
  await slave.$transaction(
    async (tx) => {
      // Concurrent deliveries and backfill must read Neon in replica write order.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${attemptId}, 0))`;
      const attempt = await master.mockTestAttempt.findUnique({
        where: { id: attemptId },
        include: { ruleVersion: true },
      });
      if (!attempt) {
        await tx.mockTestAttempt.deleteMany({ where: { id: attemptId } });
        return;
      }
      if (
        !(await tx.mockTestSet.findUnique({
          where: { id: attempt.setId },
          select: { id: true },
        }))
      ) {
        await syncMockTestSet(attempt.setId, master, slave);
      }
      const { ruleVersion, ...data } = attempt;
      if (ruleVersion) {
        await tx.examRuleVersion.createMany({
          data: {
            ...ruleVersion,
            coveredCycles: ruleVersion.coveredCycles as Prisma.InputJsonValue,
            officialSources:
              ruleVersion.officialSources as Prisma.InputJsonValue,
            config: ruleVersion.config as Prisma.InputJsonValue,
          },
          skipDuplicates: true,
        });
      }
      const row = {
        ...data,
        questionIds: data.questionIds as Prisma.InputJsonValue,
        questionSnapshots: data.questionSnapshots as Prisma.InputJsonValue,
        selections: data.selections as Prisma.InputJsonValue,
        markedQuestionIds: toJsonInput(data.markedQuestionIds),
        questionSeconds: toJsonInput(data.questionSeconds),
        result: toJsonInput(data.result),
      };
      await tx.mockTestAttempt.upsert({
        where: { id: attemptId },
        create: row,
        update: row,
      });
    },
    { timeout: 30_000 },
  );
}

export async function syncUserJobTracking(
  authUserId: string,
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
): Promise<{ savedCount: number; appliedCount: number }> {
  const { user, savedJobs, appliedJobs, outboxRows } = await readMasterSnapshot(
    master,
    async (tx) => {
      const user = await tx.authUser.findUnique({
        where: { id: authUserId },
        select: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          image: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      const outboxRows = tx.syncOutbox
        ? await tx.syncOutbox.findMany({
            where: {
              entityType: 'USER_JOB_TRACKING',
              entityId: authUserId,
              appliedToSlaveAt: null,
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, createdAt: true },
          })
        : [];
      if (!user) {
        return {
          user: null,
          savedJobs: [],
          appliedJobs: [],
          outboxRows,
        };
      }
      const [savedJobs, appliedJobs] = await Promise.all([
        tx.savedJob.findMany({ where: { authUserId } }),
        tx.appliedJob.findMany({ where: { authUserId } }),
      ]);
      return { user, savedJobs, appliedJobs, outboxRows };
    },
  );

  const outboxIds = outboxRows.map((row) => row.id);
  const ackedCandidateDate =
    outboxRows.length > 0
      ? outboxRows[outboxRows.length - 1].createdAt
      : new Date();

  if (!user) {
    await slave.$transaction([
      slave.savedJob.deleteMany({ where: { authUserId } }),
      slave.appliedJob.deleteMany({ where: { authUserId } }),
      slave.authUser.deleteMany({ where: { id: authUserId } }),
    ]);
    if (outboxIds.length > 0 && master.syncOutbox) {
      await master.syncOutbox.updateMany({
        where: { id: { in: outboxIds }, appliedToSlaveAt: null },
        data: { appliedToSlaveAt: new Date() },
      });
    }
    const checkpointDate = await computeUserTrackingCheckpoint(
      master,
      ackedCandidateDate,
    );
    await slave.$transaction((tx) =>
      upsertLocalUserTrackingCheckpoint(tx, checkpointDate),
    );
    return { savedCount: 0, appliedCount: 0 };
  }

  const trackedPostIds = [
    ...new Set([
      ...savedJobs.map((row) => row.postId),
      ...appliedJobs.map((row) => row.postId),
    ]),
  ];

  if (trackedPostIds.length > 0) {
    const existingSlavePosts = await slave.post.findMany({
      where: { id: { in: trackedPostIds } },
      select: { id: true },
    });
    const slavePostIdSet = new Set(existingSlavePosts.map((row) => row.id));
    const missingPostIds = trackedPostIds.filter(
      (id) => !slavePostIdSet.has(id),
    );
    if (missingPostIds.length > 0) {
      const masterPosts = await master.post.findMany({
        where: { id: { in: missingPostIds } },
        select: { sourceId: true },
      });
      const sourceIds = [...new Set(masterPosts.map((row) => row.sourceId))];
      for (const sourceId of sourceIds) {
        await syncSourceContent(sourceId, master, slave);
      }
    }
  }

  const savedIds = savedJobs.map((row) => row.id);
  const appliedIds = appliedJobs.map((row) => row.id);

  await slave.$transaction(async (tx) => {
    await tx.authUser.upsert({
      where: { id: user.id },
      create: user,
      update: user,
    });

    await tx.savedJob.deleteMany({
      where: {
        authUserId,
        ...(savedIds.length > 0 ? { id: { notIn: savedIds } } : {}),
      },
    });
    for (const row of savedJobs) {
      await tx.savedJob.upsert({
        where: { id: row.id },
        create: row,
        update: row,
      });
    }

    await tx.appliedJob.deleteMany({
      where: {
        authUserId,
        ...(appliedIds.length > 0 ? { id: { notIn: appliedIds } } : {}),
      },
    });
    for (const row of appliedJobs) {
      await tx.appliedJob.upsert({
        where: { id: row.id },
        create: row,
        update: row,
      });
    }
  });

  if (outboxIds.length > 0 && master.syncOutbox) {
    await master.syncOutbox.updateMany({
      where: { id: { in: outboxIds }, appliedToSlaveAt: null },
      data: { appliedToSlaveAt: new Date() },
    });
  }
  const checkpointDate = await computeUserTrackingCheckpoint(
    master,
    ackedCandidateDate,
  );
  await slave.$transaction((tx) =>
    upsertLocalUserTrackingCheckpoint(tx, checkpointDate),
  );

  return { savedCount: savedJobs.length, appliedCount: appliedJobs.length };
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
      await publishPendingNotificationOutbox({ database: slave, env }).catch(
        () => undefined,
      );
      // Job pages are served by slug, so an id alone leaves them stale.
      const posts = await slave.post.findMany({
        where: { id: { in: postIds } },
        select: { slug: true },
      });
      const targets = [...postIds, ...posts.flatMap(({ slug }) => slug ?? [])];
      await Promise.all(targets.map((id) => notifyJobsRevalidated(env, id)));
      await notifyJobsRevalidated(env);
      return;
    }
    case 'EXAM_PAPER': {
      const synced = await syncExamPaper(event.entityId, master, slave);
      if (slave.notificationOutboxEvent) {
        await publishPendingNotificationOutbox({ database: slave, env }).catch(
          () => undefined,
        );
      }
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
    case 'RECRUITMENT_UPDATE': {
      const synced = await syncRecruitmentUpdate(event.entityId, master, slave);
      await publishPendingNotificationOutbox({ database: slave, env }).catch(
        () => undefined,
      );
      if (synced.postIds.length > 0) {
        await Promise.all(
          synced.postIds.map((postId) => notifyJobsRevalidated(env, postId)),
        );
      }
      await notifyExamUpdatesRevalidated(env, {
        slug: synced.slug ?? undefined,
      });
      return;
    }
    case 'MOCK_TEST_SET': {
      const synced = await syncMockTestSet(event.entityId, master, slave);
      await notifyMockTestsRevalidated(env, {
        examKey: synced.examKey ?? undefined,
        setSlug: synced.setSlug ?? undefined,
      });
      return;
    }
    case 'MOCK_EXPLANATION':
      await syncMockExplanation(event.entityId, master, slave);
      return;
    case 'MOCK_CHAT':
      await syncMockChatMessage(event.entityId, master, slave);
      return;
    case 'MOCK_TEST_ATTEMPT':
      await syncMockTestAttempt(event.entityId, master, slave);
      return;
    case 'ADVERTISER':
      await syncAdvertiser(event.entityId, master, slave);
      return;
    case 'PREP_PROGRESS':
      await syncPrepProgress(event.entityId, master, slave);
      return;
    case 'GOVERNMENT_PREP':
      await syncGovernmentPrep(master, slave);
      return;
    case 'CORPORATE_COMPANY':
    case 'CORPORATE_ROLE': {
      const changed =
        event.entityType === 'CORPORATE_COMPANY'
          ? await syncCorporateCompany(event.entityId, master, slave)
          : await syncCorporateRole(event.entityId, master, slave);
      if (changed.paths.length) {
        const index =
          event.entityType === 'CORPORATE_COMPANY'
            ? '/corporate/jobs'
            : '/corporate/prepare';
        // Revalidation and search notifications must not roll back a successful sync.
        for (let offset = 0; offset < changed.paths.length; offset += 99) {
          const paths = changed.paths.slice(offset, offset + 99);
          const targets = new Set(paths);
          await notifyCorporateRevalidated(
            env,
            offset === 0 ? [index, ...paths] : paths,
            [
              ...(offset === 0 ? [index] : []),
              ...changed.indexable.filter((path) => targets.has(path)),
            ],
          ).catch(() => undefined);
        }
      }
      return;
    }
    case 'USER_JOB_TRACKING':
      await syncUserJobTracking(event.entityId, master, slave);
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

export async function runNotificationBootstrap(
  master: PrismaClient = prisma,
  slave: PrismaClient = prismaRead,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{
  sources: number;
  examPapers: number;
  recruitmentUpdates: number;
  trackedUsers: number;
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

  const [savedUsers, appliedUsers] = await Promise.all([
    master.savedJob.findMany({
      select: { authUserId: true },
      distinct: ['authUserId'],
    }),
    master.appliedJob.findMany({
      select: { authUserId: true },
      distinct: ['authUserId'],
    }),
  ]);
  const trackedUserIds = [
    ...new Set([
      ...savedUsers.map((row) => row.authUserId),
      ...appliedUsers.map((row) => row.authUserId),
    ]),
  ];
  for (const userId of trackedUserIds) {
    await syncUserJobTracking(userId, master, slave);
  }
  await slave.savedJob.deleteMany({
    where:
      trackedUserIds.length > 0
        ? { authUserId: { notIn: trackedUserIds } }
        : {},
  });
  await slave.appliedJob.deleteMany({
    where:
      trackedUserIds.length > 0
        ? { authUserId: { notIn: trackedUserIds } }
        : {},
  });

  const checkpointDate = await computeUserTrackingCheckpoint(master);
  await slave.$transaction((tx) =>
    upsertLocalUserTrackingCheckpoint(tx, checkpointDate),
  );
  if (slave.notificationOutboxEvent) {
    await publishPendingNotificationOutbox({ database: slave, env }).catch(
      () => undefined,
    );
  }

  return {
    sources: sourceIds.length,
    examPapers: paperIds.length,
    recruitmentUpdates: updateIds.length,
    trackedUsers: trackedUserIds.length,
  };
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
  mockTestSets: number;
  mockTestAttempts: number;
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

  const [savedUsers, appliedUsers] = await Promise.all([
    master.savedJob.findMany({
      select: { authUserId: true },
      distinct: ['authUserId'],
    }),
    master.appliedJob.findMany({
      select: { authUserId: true },
      distinct: ['authUserId'],
    }),
  ]);
  const trackedUserIds = [
    ...new Set([
      ...savedUsers.map((row) => row.authUserId),
      ...appliedUsers.map((row) => row.authUserId),
    ]),
  ];
  for (const userId of trackedUserIds) {
    await syncUserJobTracking(userId, master, slave);
  }
  await slave.savedJob.deleteMany({
    where:
      trackedUserIds.length > 0
        ? { authUserId: { notIn: trackedUserIds } }
        : {},
  });
  await slave.appliedJob.deleteMany({
    where:
      trackedUserIds.length > 0
        ? { authUserId: { notIn: trackedUserIds } }
        : {},
  });
  const checkpointDate = await computeUserTrackingCheckpoint(master);
  await slave.$transaction((tx) =>
    upsertLocalUserTrackingCheckpoint(tx, checkpointDate),
  );

  // Include replica-only owners so a deleted account's progress is cleared too.
  const owners = new Set<string>();
  for (const db of [master, slave]) {
    const rows = await db.prepProgress.groupBy({ by: ['authUserId'] });
    for (const row of rows) owners.add(row.authUserId);
  }
  for (const id of owners) await syncPrepProgress(id, master, slave);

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

  const [masterMockTestSets, masterMockTestAttempts] = await Promise.all([
    master.mockTestSet.findMany({ select: { id: true } }),
    master.mockTestAttempt.findMany({ select: { id: true } }),
  ]);
  const mockTestSetIds = masterMockTestSets.map((row) => row.id);
  const mockTestAttemptIds = masterMockTestAttempts.map((row) => row.id);

  // Prune stale attempts then sets before upserting to avoid (examKey, setSlug)
  // collisions and avoid deleting newly synced rows created during backfill.
  await slave.mockTestAttempt.deleteMany({
    where:
      mockTestAttemptIds.length > 0
        ? { id: { notIn: mockTestAttemptIds } }
        : {},
  });
  await slave.mockTestSet.deleteMany({
    where: mockTestSetIds.length > 0 ? { id: { notIn: mockTestSetIds } } : {},
  });

  for (const id of mockTestSetIds) {
    await syncMockTestSet(id, master, slave);
  }
  for (const id of mockTestAttemptIds) {
    await syncMockTestAttempt(id, master, slave);
  }
  await backfillMockAi(master, slave);

  await notifyJobsRevalidated(env);
  await notifyPapersRevalidated(env);
  await notifyMockTestsRevalidated(env);

  return {
    sources: sourceIds.length,
    examVersions: versionIds.length,
    attempts: attemptIds.length,
    examPapers: paperIds.length,
    recruitmentUpdates: updateIds.length,
    mockTestSets: mockTestSetIds.length,
    mockTestAttempts: mockTestAttemptIds.length,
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

function extractAutoClaimSyncMessages(response: unknown): StreamMessageEntry[] {
  if (
    !response ||
    typeof response !== 'object' ||
    !('messages' in response) ||
    !Array.isArray((response as { messages?: unknown }).messages)
  ) {
    return [];
  }
  const entries: StreamMessageEntry[] = [];
  for (const item of (response as { messages: unknown[] }).messages) {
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

export async function consumeSyncStreamOnce(options?: {
  master?: PrismaClient;
  slave?: PrismaClient;
  env?: NodeJS.ProcessEnv;
  consumerName?: string;
  count?: number;
  blockMs?: number;
  readPending?: boolean;
  reclaimIdleMs?: number;
  onAfterApplyBeforeAck?: (event: SyncEvent) => void | Promise<void>;
}): Promise<{ processed: number; acked: number }> {
  const env = options?.env ?? process.env;
  const master = options?.master ?? prisma;
  const slave = options?.slave ?? prismaRead;
  if (master === slave) {
    throw new Error('SLAVE_DATABASE_URL must differ from DATABASE_URL.');
  }
  const redisUrl = env.SYNC_REDIS_URL?.trim() || env.JOBS_REDIS_URL?.trim();
  if (!redisUrl) {
    throw new Error('SYNC_REDIS_URL or JOBS_REDIS_URL is required.');
  }

  const redis = createClient({ url: redisUrl });
  redis.on('error', () => {});
  await redis.connect();
  try {
    await ensureConsumerGroup(redis, SYNC_GROUP_NAME);
    const consumer = options?.consumerName ?? `worker-${process.pid}`;
    const count = options?.count ?? 20;
    let messages: StreamMessageEntry[] = [];

    if (options?.reclaimIdleMs !== undefined) {
      const reclaimed = await redis.xAutoClaim(
        SYNC_STREAM_KEY,
        SYNC_GROUP_NAME,
        consumer,
        options.reclaimIdleMs,
        '0-0',
        { COUNT: count },
      );
      messages = extractAutoClaimSyncMessages(reclaimed);
    }

    if (messages.length === 0) {
      const response: unknown = await redis.xReadGroup(
        SYNC_GROUP_NAME,
        consumer,
        { key: SYNC_STREAM_KEY, id: options?.readPending ? '0' : '>' },
        options?.blockMs !== undefined
          ? { COUNT: count, BLOCK: options.blockMs }
          : { COUNT: count },
      );
      messages = extractStreamMessages(response);
    }

    let processed = 0;
    let acked = 0;
    for (const entry of messages) {
      const event = parseStreamEvent(entry.message);
      processed += 1;
      if (event) {
        await applySyncEvent(event, master, slave, env);
        if (options?.onAfterApplyBeforeAck) {
          await options.onAfterApplyBeforeAck(event);
        }
      }
      await redis.xAck(SYNC_STREAM_KEY, SYNC_GROUP_NAME, entry.id);
      acked += 1;
    }

    return { processed, acked };
  } finally {
    await redis.quit().catch(() => redis.destroy());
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
        let messages: StreamMessageEntry[] = [];
        if (readPending) {
          const reclaimed = await redis.xAutoClaim(
            SYNC_STREAM_KEY,
            SYNC_GROUP_NAME,
            consumer,
            DEFAULT_SYNC_RECLAIM_IDLE_MS,
            '0-0',
            { COUNT: 20 },
          );
          messages = extractAutoClaimSyncMessages(reclaimed);
        }
        if (messages.length === 0) {
          const response: unknown = await redis.xReadGroup(
            SYNC_GROUP_NAME,
            consumer,
            { key: SYNC_STREAM_KEY, id: readPending ? '0' : '>' },
            { COUNT: 20, BLOCK: 5_000 },
          );
          messages = extractStreamMessages(response);
        }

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

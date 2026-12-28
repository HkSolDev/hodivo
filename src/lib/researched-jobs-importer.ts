import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Prisma, type PrismaClient } from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import { buildJobSlug } from './job-slug.js';
import {
  canonicalizeOfficialUrl,
  matchNotice,
  normalizeAdvtNumber,
  type ExistingNoticeSource,
} from './notice-identity-matcher.js';
import { closedApplicationWhere } from './application-deadline.js';
import { matchPostWithinNotice } from './post-identity-matcher.js';
import {
  prepareMergedPostVacancies,
  VacancyValidationError,
} from './vacancy-normalization.js';
import {
  extractImportBundles,
  extractNoticeAdvertisementNumber,
  flattenImportItems,
  ImportItemError,
  ImportRequestError,
  isBlockedAggregatorUrl,
  isRecord,
  mergeReviewedDetails,
  validateImportItem,
  type FlattenedImportItem,
  type ValidatedImportItem,
} from './researched-jobs-validation.js';
import {
  publishPendingSourceOutbox,
  recordSourceSyncOutbox,
} from './sync-outbox.js';
import { recordJobNotificationOutbox } from './notification-outbox.js';
import type { SyncEvent } from './sync-queue.js';

const DEFAULT_LEASE_MS = 30_000;
const DEFAULT_LEASE_WAIT_MS = 25_000;
const LEASE_POLL_INTERVAL_MS = 50;

export interface ImportJobItemResult {
  itemIndex: number;
  bundleIndex: number;
  postIndex: number | null;
  status: 'SUCCEEDED' | 'FAILED';
  action?: 'created' | 'updated';
  sourceId?: string;
  postId?: string;
  postName?: string;
  errorCode?: string;
  error?: string;
}

export interface BatchImportResult {
  batchId: string;
  idempotencyKey: string;
  replayed: boolean;
  totalItems: number;
  succeeded: number;
  failed: number;
  items: ImportJobItemResult[];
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

export function computeImportPayloadHash(
  bundles: unknown[],
  allowEmpty: boolean,
): string {
  const canonical = JSON.stringify(
    canonicalizeForHash({ allowEmpty, bundles }),
  );
  return createHash('sha256').update(canonical).digest('hex');
}

function normalizedHost(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return isRecord(error) && 'code' in error && error.code === 'P2002';
}

async function resolveSourceInTx(
  tx: Prisma.TransactionClient,
  item: ValidatedImportItem,
): Promise<{ id: string }> {
  const hosts = [
    ...new Set(
      [
        normalizedHost(item.sourceUrl),
        normalizedHost(item.officialSiteUrl),
        normalizedHost(item.notificationPdfUrl),
      ].filter((h): h is string => Boolean(h)),
    ),
  ];

  const hostFilters: Prisma.SourceWhereInput[] = hosts.flatMap((host) => [
    { url: { contains: host, mode: 'insensitive' } },
    { officialSiteUrl: { contains: host, mode: 'insensitive' } },
    { notificationPdfUrl: { contains: host, mode: 'insensitive' } },
  ]);

  const candidates = await tx.source.findMany({
    where: {
      OR: [{ name: item.sourceName }, { url: item.sourceUrl }, ...hostFilters],
    },
    take: 50,
    include: {
      posts: {
        take: 5,
        select: { reviewedDetails: true },
      },
    },
  });

  const existingNotices: ExistingNoticeSource[] = candidates.map((c) => {
    let advt: string | null = null;
    for (const p of c.posts) {
      if (isRecord(p.reviewedDetails)) {
        const extracted = extractNoticeAdvertisementNumber(
          p.reviewedDetails.advertisement_number,
        );
        if (extracted) {
          advt = extracted;
          break;
        }
      }
    }
    return {
      id: c.id,
      issuer: c.name,
      advertisementNumber: advt,
      url: c.url,
      notificationPdfUrl: c.notificationPdfUrl,
      officialSiteUrl: c.officialSiteUrl,
    };
  });

  const noticeMatch = matchNotice(
    {
      issuer: item.sourceName,
      advertisementNumber: item.advertisementNumber,
      url: item.sourceUrl,
      notificationPdfUrl: item.notificationPdfUrl,
      officialSiteUrl: item.officialSiteUrl,
    },
    existingNotices,
  );

  let matchedSource: (typeof candidates)[number] | undefined;

  if (noticeMatch.outcome === 'match') {
    matchedSource = candidates.find((c) => c.id === noticeMatch.sourceId);
  } else if (noticeMatch.outcome === 'unresolved') {
    if (noticeMatch.reason === 'missing_advt_on_shared_portal') {
      const canonicalIncoming = canonicalizeOfficialUrl(item.sourceUrl);
      // A listing page outlives its notices: one that has finished must not take in a new one.
      const finished = await tx.source.findMany({
        where: {
          id: { in: candidates.map((c) => c.id) },
          posts: { some: {}, every: closedApplicationWhere() },
        },
        select: { id: true },
      });
      const finishedIds = new Set(finished.map((source) => source.id));
      const current = candidates.filter((c) => !finishedIds.has(c.id));
      matchedSource =
        current.find((c) => c.url === item.sourceUrl) ??
        current.find(
          (c) =>
            canonicalIncoming !== null &&
            canonicalizeOfficialUrl(c.url) === canonicalIncoming,
        ) ??
        current.find((c) => c.name === item.sourceName);
    } else {
      throw new ImportItemError(
        'unresolved_source_identity',
        `Ambiguous notice identity (${noticeMatch.reason}).`,
      );
    }
  }

  if (matchedSource) {
    const srcPatch: Prisma.SourceUpdateInput = {};
    if (isBlockedAggregatorUrl(matchedSource.url) && item.sourceUrl) {
      srcPatch.url = item.sourceUrl;
    }
    if (item.notificationPdfUrl && !matchedSource.notificationPdfUrl) {
      srcPatch.notificationPdfUrl = item.notificationPdfUrl;
    }
    if (item.officialSiteUrl && !matchedSource.officialSiteUrl) {
      srcPatch.officialSiteUrl = item.officialSiteUrl;
    }
    if (item.applyUrl && !matchedSource.applyUrl) {
      srcPatch.applyUrl = item.applyUrl;
    }
    if (Object.keys(srcPatch).length > 0) {
      await tx.source.update({
        where: { id: matchedSource.id },
        data: srcPatch,
      });
    }
    return { id: matchedSource.id };
  }

  let createUrl = item.sourceUrl;
  const takenUrl = await tx.source.findUnique({
    where: { url: createUrl },
    select: { id: true },
  });
  if (takenUrl) {
    if (
      item.notificationPdfUrl &&
      item.notificationPdfUrl !== createUrl &&
      !(await tx.source.findUnique({
        where: { url: item.notificationPdfUrl },
        select: { id: true },
      }))
    ) {
      createUrl = item.notificationPdfUrl;
    } else {
      const advToken =
        normalizeAdvtNumber(item.advertisementNumber) ??
        randomUUID().slice(0, 8);
      createUrl = `${createUrl}#advt-${advToken}`;
    }
  }

  return tx.source.create({
    data: {
      name: item.sourceName,
      url: createUrl,
      notificationPdfUrl: item.notificationPdfUrl,
      officialSiteUrl: item.officialSiteUrl,
      applyUrl: item.applyUrl,
    },
    select: { id: true },
  });
}

async function applyPostPatchInTx(
  tx: Prisma.TransactionClient,
  existing: Awaited<
    ReturnType<Prisma.TransactionClient['post']['findMany']>
  >[number],
  item: ValidatedImportItem,
): Promise<{ postId: string; action: 'updated' }> {
  const now = new Date();
  const publishedAt = existing.publishedAt ?? now;
  const allowVacancyOverwrite =
    item.targetSlug !== null || item.targetPostId !== null;
  let mergedVacancies: ReturnType<typeof prepareMergedPostVacancies>;
  try {
    const mergedRd = mergeReviewedDetails(
      existing.reviewedDetails,
      item.reviewedDetails,
      true,
      { allowVacancyOverwrite },
    );
    mergedVacancies = prepareMergedPostVacancies({
      existingVacancies: existing.vacancies,
      existingReviewedDetails: existing.reviewedDetails,
      incomingVacancies: item.vacancies,
      incomingReviewedDetails: item.reviewedDetails,
      mergedReviewedDetails: mergedRd,
      allowVacancyOverwrite,
      allowTotalOverwrite: true,
    });
  } catch (err) {
    if (err instanceof VacancyValidationError) {
      throw new ImportItemError(err.code, err.message);
    }
    throw err;
  }
  const postPatch: Prisma.PostUpdateInput = {
    reviewedDetails: mergedVacancies.reviewedDetails as Prisma.InputJsonObject,
    reviewedAt: now,
    reviewNote: item.reviewNote,
    ...(existing.publishedAt ? {} : { publishedAt }),
  };

  if (item.seoTitle !== undefined) postPatch.seoTitle = item.seoTitle;
  if (item.departmentLogoPath !== undefined)
    postPatch.departmentLogoPath = item.departmentLogoPath;
  if (item.organization !== null) postPatch.organization = item.organization;
  if (item.examKey !== null) postPatch.examKey = item.examKey;
  if (item.postGroup !== null) postPatch.postGroup = item.postGroup;
  if (mergedVacancies.vacancies !== null) {
    postPatch.vacancies = mergedVacancies.vacancies;
  }
  if (item.payLevel !== null) postPatch.payLevel = item.payLevel;
  if (item.minAge !== null) postPatch.minAge = item.minAge;
  if (item.maxAge !== null) postPatch.maxAge = item.maxAge;
  if (item.applicationLastDate !== null) {
    postPatch.applicationLastDate = item.applicationLastDate;
  }
  if (item.officialPostedDate !== null) {
    postPatch.officialPostedDate = item.officialPostedDate;
  }
  if (item.ageAsOnDate !== null) postPatch.ageAsOnDate = item.ageAsOnDate;
  if (item.educationRequired !== null) {
    postPatch.educationRequired = item.educationRequired;
  }
  if (item.minEducationLevel !== null) {
    postPatch.minEducationLevel = item.minEducationLevel;
  }
  if (item.minMarksPercent !== null) {
    postPatch.minMarksPercent = item.minMarksPercent;
  }
  if (item.categoryRelaxationApplies !== null) {
    postPatch.categoryRelaxationApplies = item.categoryRelaxationApplies;
  }
  if (item.categoryRelaxationRules !== null) {
    postPatch.categoryRelaxationRules = item.categoryRelaxationRules;
  }
  if (item.eligibilityRules !== null) {
    postPatch.eligibilityRules = item.eligibilityRules;
  }
  if (!existing.slug) {
    postPatch.slug = buildJobSlug({
      id: existing.id,
      postName: existing.postName,
      officialPostedDate:
        item.officialPostedDate ?? existing.officialPostedDate,
      applicationLastDate:
        item.applicationLastDate ?? existing.applicationLastDate,
      publishedAt,
    });
  }

  await tx.post.update({
    where: { id: existing.id },
    data: postPatch,
  });
  if (existing.publishedAt === null) {
    await recordJobNotificationOutbox(tx, existing.id);
  }
  return { postId: existing.id, action: 'updated' };
}

async function resolveTargetPostInTx(
  tx: Prisma.TransactionClient,
  item: ValidatedImportItem,
): Promise<{ sourceId: string; postId: string; action: 'updated' }> {
  const existing = item.targetPostId
    ? await tx.post.findUnique({ where: { id: item.targetPostId } })
    : item.targetSlug
      ? await tx.post.findUnique({ where: { slug: item.targetSlug } })
      : null;

  if (
    !existing ||
    (item.targetSlug && existing.slug !== item.targetSlug) ||
    (item.targetPostId && existing.id !== item.targetPostId)
  ) {
    const label = item.targetPostId ?? item.targetSlug ?? 'unknown';
    throw new ImportItemError(
      'target_not_found',
      `Target job "${label}" was not found.`,
    );
  }

  const existingSource = await tx.source.findUnique({
    where: { id: existing.sourceId },
  });
  if (existingSource) {
    const srcPatch: Prisma.SourceUpdateInput = {};
    if (item.notificationPdfUrl && !existingSource.notificationPdfUrl) {
      srcPatch.notificationPdfUrl = item.notificationPdfUrl;
    }
    if (item.officialSiteUrl && !existingSource.officialSiteUrl) {
      srcPatch.officialSiteUrl = item.officialSiteUrl;
    }
    if (item.applyUrl && !existingSource.applyUrl) {
      srcPatch.applyUrl = item.applyUrl;
    }
    if (Object.keys(srcPatch).length > 0) {
      await tx.source.update({
        where: { id: existingSource.id },
        data: srcPatch,
      });
    }
  }

  const { postId, action } = await applyPostPatchInTx(tx, existing, item);
  return { sourceId: existing.sourceId, postId, action };
}

async function resolvePostInTx(
  tx: Prisma.TransactionClient,
  sourceId: string,
  item: ValidatedImportItem,
): Promise<{ postId: string; action: 'created' | 'updated' }> {
  const existingPosts = await tx.post.findMany({
    where: { sourceId },
    orderBy: { id: 'asc' },
  });

  const postMatch = matchPostWithinNotice(
    {
      postName: item.postName,
      postCode: item.postCode,
    },
    existingPosts.map((p) => ({
      id: p.id,
      postName: p.postName,
      postCode:
        isRecord(p.reviewedDetails) &&
        typeof p.reviewedDetails.post_code === 'string'
          ? p.reviewedDetails.post_code
          : null,
    })),
  );

  if (postMatch.outcome === 'unresolved') {
    throw new ImportItemError(
      'unresolved_post_identity',
      `Ambiguous post identity (${postMatch.reason}) for "${item.postName}".`,
    );
  }

  if (postMatch.outcome === 'match') {
    const existing = existingPosts.find((p) => p.id === postMatch.postId)!;
    return applyPostPatchInTx(tx, existing, item);
  }

  const now = new Date();

  const created = await tx.post.create({
    data: {
      sourceId,
      postName: item.postName,
      seoTitle: item.seoTitle,
      departmentLogoPath: item.departmentLogoPath,
      examKey: item.examKey,
      organization: item.organization,
      postGroup: item.postGroup,
      payLevel: item.payLevel,
      minAge: item.minAge,
      maxAge: item.maxAge,
      vacancies: item.vacancies,
      applicationLastDate: item.applicationLastDate,
      officialPostedDate: item.officialPostedDate,
      ageAsOnDate: item.ageAsOnDate,
      educationRequired: item.educationRequired,
      minEducationLevel: item.minEducationLevel,
      minMarksPercent: item.minMarksPercent,
      categoryRelaxationApplies: item.categoryRelaxationApplies,
      categoryRelaxationRules: item.categoryRelaxationRules ?? Prisma.DbNull,
      eligibilityRules: item.eligibilityRules ?? Prisma.DbNull,
      reviewedDetails: item.reviewedDetails as Prisma.InputJsonObject,
      reviewedAt: now,
      publishedAt: now,
      reviewNote: item.reviewNote,
    },
    select: {
      id: true,
      postName: true,
      officialPostedDate: true,
      applicationLastDate: true,
      publishedAt: true,
    },
  });
  const slug = buildJobSlug(created);
  await tx.post.update({
    where: { id: created.id },
    data: { slug },
  });
  await recordJobNotificationOutbox(tx, created.id);
  return { postId: created.id, action: 'created' };
}

function toItemResult(row: {
  itemIndex: number;
  bundleIndex: number;
  postIndex: number | null;
  status: 'SUCCEEDED' | 'FAILED';
  action: string | null;
  sourceId: string | null;
  postId: string | null;
  postName: string | null;
  errorCode: string | null;
  error: string | null;
}): ImportJobItemResult {
  if (row.status === 'SUCCEEDED') {
    return {
      itemIndex: row.itemIndex,
      bundleIndex: row.bundleIndex,
      postIndex: row.postIndex,
      status: 'SUCCEEDED',
      action: row.action === 'updated' ? 'updated' : 'created',
      ...(row.sourceId ? { sourceId: row.sourceId } : {}),
      ...(row.postId ? { postId: row.postId } : {}),
      ...(row.postName ? { postName: row.postName } : {}),
    };
  }
  return {
    itemIndex: row.itemIndex,
    bundleIndex: row.bundleIndex,
    postIndex: row.postIndex,
    status: 'FAILED',
    ...(row.postName ? { postName: row.postName } : {}),
    errorCode: row.errorCode ?? 'import_item_failed',
    error: row.error ?? 'Item failed to import.',
  };
}

function formatBatchResponse(
  batchId: string,
  idempotencyKey: string,
  replayed: boolean,
  rows: Array<Parameters<typeof toItemResult>[0]>,
): BatchImportResult {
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

async function processSingleItem(
  database: PrismaClient,
  batchId: string,
  flatItem: FlattenedImportItem,
  allowEmpty: boolean,
): Promise<void> {
  let validated: ValidatedImportItem;
  try {
    validated = validateImportItem(flatItem, allowEmpty);
  } catch (err) {
    const errorCode =
      err instanceof ImportItemError ? err.errorCode : 'validation_error';
    const message =
      err instanceof Error ? err.message : 'Invalid job import item.';
    const rawPostName =
      isRecord(flatItem.post) && typeof flatItem.post.postName === 'string'
        ? flatItem.post.postName.trim().slice(0, 300)
        : null;
    try {
      await database.importJobItem.create({
        data: {
          batchId,
          itemIndex: flatItem.itemIndex,
          bundleIndex: flatItem.bundleIndex,
          postIndex: flatItem.postIndex,
          status: 'FAILED',
          postName: rawPostName || null,
          errorCode,
          error: message,
        },
      });
    } catch (createErr) {
      if (!isUniqueConstraintError(createErr)) throw createErr;
    }
    return;
  }

  try {
    await database.$transaction(async (tx) => {
      let sourceId: string;
      let postId: string;
      let action: 'created' | 'updated';
      if (validated.targetPostId || validated.targetSlug) {
        ({ sourceId, postId, action } = await resolveTargetPostInTx(
          tx,
          validated,
        ));
      } else {
        const source = await resolveSourceInTx(tx, validated);
        sourceId = source.id;
        ({ postId, action } = await resolvePostInTx(tx, source.id, validated));
      }
      await recordSourceSyncOutbox(tx, sourceId);
      await tx.importJobItem.create({
        data: {
          batchId,
          itemIndex: flatItem.itemIndex,
          bundleIndex: flatItem.bundleIndex,
          postIndex: flatItem.postIndex,
          status: 'SUCCEEDED',
          action,
          sourceId,
          postId,
          postName: validated.postName,
        },
      });
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return;
    }
    const errorCode =
      err instanceof ImportItemError ? err.errorCode : 'persistence_error';
    const message =
      err instanceof ImportItemError ? err.message : 'Failed to save job item.';
    try {
      await database.importJobItem.create({
        data: {
          batchId,
          itemIndex: flatItem.itemIndex,
          bundleIndex: flatItem.bundleIndex,
          postIndex: flatItem.postIndex,
          status: 'FAILED',
          postName: validated.postName,
          errorCode,
          error: message,
        },
      });
    } catch (createErr) {
      if (!isUniqueConstraintError(createErr)) throw createErr;
    }
  }
}

export interface RunImportOptions {
  idempotencyKey: string;
  body: unknown;
  database?: PrismaClient;
  env?: NodeJS.ProcessEnv;
  leaseMs?: number;
  leaseWaitMs?: number;
  publishEvents?: (
    events: readonly SyncEvent[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
  afterItemCommit?: (itemIndex: number) => Promise<void>;
}

export async function runIdempotentBatchImport(
  options: RunImportOptions,
): Promise<BatchImportResult> {
  const database = options.database ?? prisma;
  const env = options.env ?? process.env;
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const leaseWaitMs = options.leaseWaitMs ?? DEFAULT_LEASE_WAIT_MS;

  const { bundles, allowEmpty } = extractImportBundles(options.body);
  const flatItems = flattenImportItems(bundles);
  const payloadHash = computeImportPayloadHash(bundles, allowEmpty);

  let batch = await database.importJobBatch.findUnique({
    where: { idempotencyKey: options.idempotencyKey },
  });
  if (!batch) {
    try {
      batch = await database.importJobBatch.create({
        data: {
          idempotencyKey: options.idempotencyKey,
          payloadHash,
          totalItems: flatItems.length,
          status: 'IN_PROGRESS',
        },
      });
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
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

  const leaseOwner = randomUUID();
  const waitDeadline = Date.now() + leaseWaitMs;

  while (true) {
    const now = new Date();
    const acquired = await database.importJobBatch.updateMany({
      where: {
        id: batch.id,
        status: 'IN_PROGRESS',
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }],
      },
      data: {
        leaseOwner,
        leaseExpiresAt: new Date(now.getTime() + leaseMs),
      },
    });

    if (acquired.count === 1) {
      break;
    }

    const latest = await database.importJobBatch.findUniqueOrThrow({
      where: { id: batch.id },
    });
    if (latest.status === 'COMPLETED') {
      const saved = await database.importJobItem.findMany({
        where: { batchId: batch.id },
        orderBy: { itemIndex: 'asc' },
      });
      return formatBatchResponse(batch.id, batch.idempotencyKey, true, saved);
    }

    if (Date.now() >= waitDeadline) {
      throw new ImportRequestError(
        409,
        'An import with this Idempotency-Key is currently in progress.',
      );
    }
    await delay(LEASE_POLL_INTERVAL_MS);
  }

  let completedSuccessfully = false;
  let replayedFromExisting = false;
  try {
    const existingItems = await database.importJobItem.findMany({
      where: { batchId: batch.id },
      orderBy: { itemIndex: 'asc' },
    });
    const completedIndexes = new Set(existingItems.map((row) => row.itemIndex));
    if (existingItems.length > 0) {
      replayedFromExisting = true;
    }

    for (const flatItem of flatItems) {
      if (completedIndexes.has(flatItem.itemIndex)) {
        continue;
      }
      await processSingleItem(database, batch.id, flatItem, allowEmpty);
      if (options.afterItemCommit) {
        await options.afterItemCommit(flatItem.itemIndex);
      }
      if ((flatItem.itemIndex + 1) % 25 === 0) {
        await database.importJobBatch.updateMany({
          where: { id: batch.id, leaseOwner },
          data: { leaseExpiresAt: new Date(Date.now() + leaseMs) },
        });
      }
    }

    const finalItems = await database.importJobItem.findMany({
      where: { batchId: batch.id },
      orderBy: { itemIndex: 'asc' },
    });

    if (finalItems.length >= flatItems.length) {
      await database.importJobBatch.updateMany({
        where: { id: batch.id, leaseOwner },
        data: {
          status: 'COMPLETED',
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      });
      completedSuccessfully = true;
    }

    // Best-effort publish of pending outbox rows; Redis outage never fails the import.
    await publishPendingSourceOutbox({
      database,
      env,
      limit: Math.min(500, Math.max(100, flatItems.length)),
      publishEvents: options.publishEvents,
    }).catch(() => undefined);

    return formatBatchResponse(
      batch.id,
      batch.idempotencyKey,
      replayedFromExisting,
      finalItems,
    );
  } finally {
    if (!completedSuccessfully) {
      await database.importJobBatch
        .updateMany({
          where: { id: batch.id, leaseOwner, status: 'IN_PROGRESS' },
          data: { leaseOwner: null, leaseExpiresAt: null },
        })
        .catch(() => undefined);
    }
  }
}

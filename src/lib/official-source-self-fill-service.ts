import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';
import {
  runBoundedOfficialLookup,
  type LookupAdapters,
  type LookupBudget,
} from './official-source-lookup.js';
import type { VerifiableField } from './official-source-verifier.js';
import { notifyJobsRevalidated } from './notify-jobs-revalidation.js';
import {
  publishPendingSourceOutbox,
  recordSourceSyncOutbox,
} from './sync-outbox.js';

const EXTRACTION_VERSION = 'step-3c-v1';
const BASE_BACKOFF_SECONDS = 300;
const MAX_BACKOFF_SECONDS = 3600;
const CLAIM_LEASE_MS = 60_000;

export interface SelfFillPostTarget {
  postId: string;
  sourceId: string;
  issuer: string;
  advertisementNumber: string | null;
  trustedOfficialHosts: readonly string[];
  missingOrDisputedFields: readonly VerifiableField[];
}

export interface SelfFillRunResult {
  status:
    | 'applied'
    | 'already_applied'
    | 'sync_retry_scheduled'
    | 'sync_retried'
    | 'stale_skipped'
    | 'retry_scheduled'
    | 'claim_conflict';
  postId: string;
  wrotePost: boolean;
  reason?: string;
  proposedUpdates?: {
    applicationLastDate?: string;
    currentDocumentDate?: string | null;
  };
  nextRetryAt?: Date | null;
  recordId?: string;
}

export interface SelfFillPostCommitHooks {
  enqueueSync?: (sourceId: string) => Promise<boolean>;
  revalidateJob?: (postId: string) => Promise<boolean>;
}

export function buildSelfFillBundleId(
  postId: string,
  missingFields: readonly VerifiableField[],
): string {
  const sorted = [...new Set(missingFields)].sort().join(',');
  return `self-fill:${postId}:${sorted}`;
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function computeBackoffSeconds(retryCount: number): number {
  const exp = Math.min(retryCount, 4);
  return Math.min(BASE_BACKOFF_SECONDS * 2 ** exp, MAX_BACKOFF_SECONDS);
}

function formatDateIso(d: Date | null | undefined): string | null {
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

export async function runSelfFillAttemptForListing(input: {
  prisma: PrismaClient;
  target: SelfFillPostTarget;
  adapters: LookupAdapters;
  budget?: Partial<LookupBudget>;
  now?: Date;
  hooks?: SelfFillPostCommitHooks;
}): Promise<SelfFillRunResult> {
  const { prisma, target, adapters, budget, hooks } = input;
  const now = input.now ?? new Date();
  const bundleId = buildSelfFillBundleId(
    target.postId,
    target.missingOrDisputedFields,
  );

  // 1. Atomic claim on existing record (or create a claiming lease).
  const existingLatest = await prisma.automatedNoticeRecord.findFirst({
    where: { bundleId },
    orderBy: { updatedAt: 'desc' },
  });

  if (existingLatest?.decision === 'accepted') {
    return {
      status: 'already_applied',
      postId: target.postId,
      wrotePost: false,
      recordId: existingLatest.id,
    };
  }

  let claimedRecordId: string | null = null;
  let previousSectionFingerprints = new Set<string>();
  let existingDocumentDate: string | null = null;
  let retryCount = existingLatest?.retryCount ?? 0;

  if (existingLatest) {
    const lineage = existingLatest.auditLineage as {
      seenSectionFingerprints?: string[];
      currentDocumentDate?: string | null;
    } | null;
    if (Array.isArray(lineage?.seenSectionFingerprints)) {
      previousSectionFingerprints = new Set(lineage.seenSectionFingerprints);
    }
    if (typeof lineage?.currentDocumentDate === 'string') {
      existingDocumentDate = lineage.currentDocumentDate;
    }

    const leaseUntil = new Date(now.getTime() + CLAIM_LEASE_MS);
    const claimed = await prisma.automatedNoticeRecord.updateMany({
      where: {
        id: existingLatest.id,
        decision: 'retryable',
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
      },
      data: {
        decision: 'retryable',
        publicationStatus: 'retryable',
        reasonCodes: ['claiming'] as Prisma.InputJsonValue,
        nextRetryAt: leaseUntil,
      },
    });
    if (claimed.count === 0) {
      return {
        status: 'claim_conflict',
        postId: target.postId,
        wrotePost: false,
        recordId: existingLatest.id,
      };
    }
    claimedRecordId = existingLatest.id;
  }

  // 2. Load current listing + sibling posts in the same source.
  const post = await prisma.post.findUnique({
    where: { id: target.postId },
    include: { source: { include: { posts: true } } },
  });
  if (!post) {
    return {
      status: 'stale_skipped',
      postId: target.postId,
      wrotePost: false,
      reason: 'post_not_found',
    };
  }
  const verifiedDeadlineSnapshot = post.applicationLastDate;

  const seenSectionFingerprints = new Set(previousSectionFingerprints);
  const wrappedAdapters: LookupAdapters = {
    search: adapters.search,
    fetchPage: adapters.fetchPage,
    proposeFromOfficialSection: async (sectionInput) => {
      const fp = sha256Hex(
        `${sectionInput.sourceUrl}\n${sectionInput.pageOrSection}\n${sectionInput.text}`,
      );
      if (previousSectionFingerprints.has(fp)) {
        // Skip repeated AI extraction on unchanged official section text.
        return null;
      }
      seenSectionFingerprints.add(fp);
      return adapters.proposeFromOfficialSection(sectionInput);
    },
  };

  const report = await runBoundedOfficialLookup({
    knownNotice: {
      issuer: target.issuer,
      advertisementNumber: target.advertisementNumber,
      existingLastDate: formatDateIso(post.applicationLastDate),
      existingDocumentDate,
    },
    knownPost: {
      id: post.id,
      postName: post.postName,
      postCode: null,
    },
    missingOrDisputedFields: target.missingOrDisputedFields,
    trustedOfficialHosts: target.trustedOfficialHosts,
    existingSources: [
      {
        id: post.source.id,
        noticeKey: target.advertisementNumber
          ? `advt:${target.issuer.toLowerCase().replace(/[^a-z0-9]+/g, '-')}:${target.advertisementNumber.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
          : null,
        issuer: target.issuer,
        advertisementNumber: target.advertisementNumber,
        url: post.source.url,
      },
    ],
    existingPostsInNotice: post.source.posts.map((p) => ({
      id: p.id,
      postName: p.postName,
      postCode: null,
      vacancies: p.vacancies,
      applicationLastDate: formatDateIso(p.applicationLastDate),
    })),
    budget,
    adapters: wrappedAdapters,
  });

  // 3. Unresolved -> persist retry state without touching Post.
  if (report.decision.outcome !== 'update') {
    retryCount += 1;
    const backoffSeconds = computeBackoffSeconds(retryCount);
    const nextRetryAt = new Date(now.getTime() + backoffSeconds * 1000);
    const reason =
      report.decision.outcome === 'unresolved'
        ? report.decision.reason
        : 'distinct_not_update';
    const evidenceFingerprint = sha256Hex(
      JSON.stringify({
        outcome: report.decision.outcome,
        reason,
        officialUrlChecked: report.officialUrlChecked,
        seen: [...seenSectionFingerprints].sort(),
      }),
    );

    const recordData = {
      bundleId,
      evidenceFingerprint,
      extractionVersion: EXTRACTION_VERSION,
      decision: 'retryable',
      publicationStatus: 'retryable',
      persistenceAllowed: false,
      reasonCodes: [reason] as Prisma.InputJsonValue,
      retryCount,
      backoffSeconds,
      nextRetryAt,
      noticeIdentity: {
        postId: target.postId,
        sourceId: target.sourceId,
        issuer: target.issuer,
        advertisementNumber: target.advertisementNumber,
        trustedOfficialHosts: [...target.trustedOfficialHosts],
        missingOrDisputedFields: [...target.missingOrDisputedFields],
      } as Prisma.InputJsonValue,
      auditLineage: {
        lastReason: reason,
        officialUrlChecked: report.officialUrlChecked,
        officialProvenance: report.officialProvenance,
        seenSectionFingerprints: [...seenSectionFingerprints],
      } as unknown as Prisma.InputJsonValue,
      sourceId: target.sourceId,
    };

    const saved = claimedRecordId
      ? await prisma.automatedNoticeRecord.update({
          where: { id: claimedRecordId },
          data: recordData,
        })
      : await prisma.automatedNoticeRecord.upsert({
          where: {
            bundleId_evidenceFingerprint: { bundleId, evidenceFingerprint },
          },
          create: recordData,
          update: recordData,
        });

    return {
      status: 'retry_scheduled',
      postId: target.postId,
      wrotePost: false,
      reason,
      nextRetryAt,
      recordId: saved.id,
    };
  }

  // 4. Verified update -> recheck current Post inside transaction before writing.
  const proposed = report.decision.proposedUpdates;
  const txResult = await prisma.$transaction(async (tx) => {
    const freshPost = await tx.post.findUnique({
      where: {
        id:
          report.decision.outcome === 'update'
            ? report.decision.postId
            : target.postId,
      },
    });
    if (!freshPost) {
      return {
        status: 'stale_skipped' as const,
        wrotePost: false,
        reason: 'post_not_found',
      };
    }

    const updateData: Prisma.PostUpdateInput = {};
    let alreadyMatchesAll = true;

    if (proposed.applicationLastDate) {
      const currentIso = formatDateIso(freshPost.applicationLastDate);
      const hasNewerRevision =
        Boolean(proposed.currentDocumentDate) &&
        (!existingDocumentDate ||
          proposed.currentDocumentDate! > existingDocumentDate);
      if (currentIso === proposed.applicationLastDate) {
        // Already applied.
      } else if (
        currentIso &&
        currentIso > proposed.applicationLastDate &&
        !hasNewerRevision
      ) {
        return {
          status: 'stale_skipped' as const,
          wrotePost: false,
          reason: 'existing_deadline_is_newer',
        };
      } else {
        updateData.applicationLastDate = new Date(
          `${proposed.applicationLastDate}T00:00:00.000Z`,
        );
        alreadyMatchesAll = false;
      }
    }

    const evidenceFingerprint = sha256Hex(
      JSON.stringify({
        outcome: 'update',
        postId: freshPost.id,
        proposed,
        evidence: report.decision.evidence,
      }),
    );

    const appliedRecordData = {
      bundleId,
      evidenceFingerprint,
      extractionVersion: EXTRACTION_VERSION,
      decision: 'accepted',
      publicationStatus: 'published',
      persistenceAllowed: true,
      reasonCodes: ['verified_self_fill_applied'] as Prisma.InputJsonValue,
      retryCount,
      backoffSeconds: 0,
      nextRetryAt: null,
      noticeIdentity: {
        postId: freshPost.id,
        sourceId: freshPost.sourceId,
        issuer: target.issuer,
        advertisementNumber: target.advertisementNumber,
        trustedOfficialHosts: [...target.trustedOfficialHosts],
        missingOrDisputedFields: [...target.missingOrDisputedFields],
      } as Prisma.InputJsonValue,
      auditLineage: {
        appliedAt: now.toISOString(),
        currentDocumentDate:
          proposed.currentDocumentDate ?? existingDocumentDate,
        officialUrlChecked: report.officialUrlChecked,
        officialProvenance: report.officialProvenance,
        proposedUpdates: proposed,
        evidence: report.decision.evidence,
      } as unknown as Prisma.InputJsonValue,
      sourceId: freshPost.sourceId,
    };

    if (!alreadyMatchesAll && Object.keys(updateData).length > 0) {
      const conditional = await tx.post.updateMany({
        where: {
          id: freshPost.id,
          applicationLastDate: verifiedDeadlineSnapshot,
        },
        data: updateData,
      });
      if (conditional.count === 0) {
        return {
          status: 'stale_skipped' as const,
          wrotePost: false,
          reason: 'concurrent_listing_modification',
        };
      }
      await recordSourceSyncOutbox(tx, freshPost.sourceId);
    }

    const saved = claimedRecordId
      ? await tx.automatedNoticeRecord.update({
          where: { id: claimedRecordId },
          data: appliedRecordData,
        })
      : await tx.automatedNoticeRecord.upsert({
          where: {
            bundleId_evidenceFingerprint: { bundleId, evidenceFingerprint },
          },
          create: appliedRecordData,
          update: appliedRecordData,
        });

    return {
      status: alreadyMatchesAll
        ? ('already_applied' as const)
        : ('applied' as const),
      wrotePost: !alreadyMatchesAll,
      recordId: saved.id,
      sourceId: freshPost.sourceId,
    };
  });

  if (
    txResult.wrotePost &&
    txResult.sourceId &&
    'recordId' in txResult &&
    txResult.recordId
  ) {
    const enqueue =
      hooks?.enqueueSync ??
      (async () => {
        const res = await publishPendingSourceOutbox({ database: prisma });
        return res.synced;
      });
    const revalidate =
      hooks?.revalidateJob ??
      ((postId: string) => notifyJobsRevalidated(process.env, postId));
    const [syncRes, revalRes] = await Promise.allSettled([
      enqueue(txResult.sourceId),
      revalidate(target.postId),
    ]);
    const syncOk = syncRes.status === 'fulfilled' && syncRes.value === true;
    const revalOk = revalRes.status === 'fulfilled' && revalRes.value === true;
    if (!syncOk || !revalOk) {
      const nextRetryAt = new Date(now.getTime() + 60_000);
      await prisma.automatedNoticeRecord.update({
        where: { id: txResult.recordId },
        data: {
          decision: 'retryable',
          publicationStatus: 'retryable',
          reasonCodes: ['sync_pending'] as Prisma.InputJsonValue,
          nextRetryAt,
        },
      });
      return {
        status: 'sync_retry_scheduled',
        postId: target.postId,
        wrotePost: true,
        reason: 'post_commit_sync_failed',
        proposedUpdates: {
          ...(proposed.applicationLastDate
            ? { applicationLastDate: proposed.applicationLastDate }
            : {}),
          currentDocumentDate: proposed.currentDocumentDate ?? null,
        },
        nextRetryAt,
        recordId: txResult.recordId,
      };
    }
  }

  return {
    status: txResult.status,
    postId: target.postId,
    wrotePost: txResult.wrotePost,
    reason: 'reason' in txResult ? txResult.reason : undefined,
    proposedUpdates: {
      ...(proposed.applicationLastDate
        ? { applicationLastDate: proposed.applicationLastDate }
        : {}),
      currentDocumentDate: proposed.currentDocumentDate ?? null,
    },
    recordId: 'recordId' in txResult ? txResult.recordId : undefined,
  };
}

export async function runDueSelfFillRetries(input: {
  prisma: PrismaClient;
  adapters: LookupAdapters;
  budget?: Partial<LookupBudget>;
  now?: Date;
  limit?: number;
  hooks?: SelfFillPostCommitHooks;
}): Promise<SelfFillRunResult[]> {
  const now = input.now ?? new Date();
  const dueRecords = await input.prisma.automatedNoticeRecord.findMany({
    where: {
      bundleId: { startsWith: 'self-fill:' },
      decision: 'retryable',
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    orderBy: { nextRetryAt: 'asc' },
    take: input.limit ?? 10,
  });

  const results: SelfFillRunResult[] = [];
  for (const record of dueRecords) {
    const identity = record.noticeIdentity as {
      postId?: string;
      sourceId?: string;
      issuer?: string;
      advertisementNumber?: string | null;
      trustedOfficialHosts?: string[];
      missingOrDisputedFields?: VerifiableField[];
    } | null;
    if (!identity?.postId || !identity.sourceId || !identity.issuer) continue;

    const reasonCodes = Array.isArray(record.reasonCodes)
      ? record.reasonCodes
      : [];
    if (reasonCodes.includes('sync_pending')) {
      const enqueue =
        input.hooks?.enqueueSync ??
        (async () => {
          const res = await publishPendingSourceOutbox({
            database: input.prisma,
          });
          return res.synced;
        });
      const revalidate =
        input.hooks?.revalidateJob ??
        ((postId: string) => notifyJobsRevalidated(process.env, postId));
      const [syncRes, revalRes] = await Promise.allSettled([
        enqueue(identity.sourceId),
        revalidate(identity.postId),
      ]);
      const syncOk = syncRes.status === 'fulfilled' && syncRes.value === true;
      const revalOk =
        revalRes.status === 'fulfilled' && revalRes.value === true;
      if (syncOk && revalOk) {
        await input.prisma.automatedNoticeRecord.update({
          where: { id: record.id },
          data: {
            decision: 'accepted',
            publicationStatus: 'published',
            reasonCodes: [
              'verified_self_fill_applied',
            ] as Prisma.InputJsonValue,
            nextRetryAt: null,
          },
        });
        results.push({
          status: 'sync_retried',
          postId: identity.postId,
          wrotePost: false,
          recordId: record.id,
        });
      } else {
        const nextRetryAt = new Date(now.getTime() + 60_000);
        await input.prisma.automatedNoticeRecord.update({
          where: { id: record.id },
          data: { nextRetryAt },
        });
        results.push({
          status: 'sync_retry_scheduled',
          postId: identity.postId,
          wrotePost: false,
          reason: 'post_commit_sync_failed',
          nextRetryAt,
          recordId: record.id,
        });
      }
      continue;
    }

    const res = await runSelfFillAttemptForListing({
      prisma: input.prisma,
      target: {
        postId: identity.postId,
        sourceId: identity.sourceId,
        issuer: identity.issuer,
        advertisementNumber: identity.advertisementNumber ?? null,
        trustedOfficialHosts: identity.trustedOfficialHosts ?? [],
        missingOrDisputedFields: identity.missingOrDisputedFields ?? [
          'applicationLastDate',
        ],
      },
      adapters: input.adapters,
      budget: input.budget,
      now,
      hooks: input.hooks,
    });
    results.push(res);
  }
  return results;
}

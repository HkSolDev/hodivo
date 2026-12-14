import type {
  NotificationOutboxEvent,
  PrismaClient,
} from '../../generated/prisma/index.js';
import { USER_JOB_TRACKING_CHECKPOINT_KEY } from './notification-db.js';

const EXAM_KEY_ALIASES: Readonly<Record<string, string>> = {
  'cbse-ctet': 'ctet',
  'cbse-ctet-december': 'ctet',
  'bseb-bihar-stet': 'bihar-stet',
  'ssc-cpo-si': 'ssc-cpo',
  'dsssb-mts-810-26': 'dsssb-mts',
  'rrb-ntpc-ug': 'rrb-ntpc',
  'rrb-ntpc-undergraduate': 'rrb-ntpc',
  'ssc-gd-constable': 'ssc-gd',
};

const VERIFIED_RELATED_EXAM_TRACKS: Readonly<Record<string, readonly string[]>> =
  {
    'ssc-cgl': ['ssc-chsl', 'ssc-cpo'],
    'ssc-chsl': ['ssc-cgl', 'ssc-mts'],
    'ssc-mts': ['ssc-chsl'],
    'ssc-cpo': ['ssc-cgl'],
    'ssc-gd': ['rpf-constable', 'crpf-constable'],
    'rpf-constable': ['ssc-gd', 'crpf-constable'],
    'ibps-po': ['ibps-clerk', 'sbi-po'],
    'ibps-clerk': ['ibps-po', 'sbi-clerk'],
    'ibps-rrb-po': ['ibps-rrb-clerk'],
    'ibps-rrb-clerk': ['ibps-rrb-po'],
    'sbi-po': ['ibps-po', 'sbi-clerk'],
    'sbi-clerk': ['ibps-clerk', 'sbi-po'],
    'rrb-ntpc': ['rrb-group-d'],
    'rrb-group-d': ['rrb-ntpc'],
    'upsc-cds': ['afcat'],
    afcat: ['upsc-cds'],
    ctet: ['uptet', 'htet', 'reet'],
    uptet: ['ctet'],
    htet: ['ctet'],
    reet: ['ctet'],
  };

export function canonicalizeExamKey(raw: string | null | undefined): string | null {
  const normalized = raw?.trim().toLowerCase();
  if (!normalized) return null;
  if (/^ibps-crp-rrbs-[ivxlcdm]+-office-assistant$/.test(normalized)) {
    return 'ibps-rrb-clerk';
  }
  return EXAM_KEY_ALIASES[normalized] ?? normalized;
}

export function matchingExamTracksForJob(
  rawExamKey: string | null | undefined,
): Set<string> {
  const canonical = canonicalizeExamKey(rawExamKey);
  if (!canonical) return new Set();
  const related = VERIFIED_RELATED_EXAM_TRACKS[canonical] ?? [];
  return new Set([canonical, ...related]);
}

export interface NotificationPilotConfig {
  enabled: boolean;
  allowedUserIds: Set<string>;
}

export function parseNotificationPilotConfig(
  env: NodeJS.ProcessEnv = process.env,
): NotificationPilotConfig {
  const enabled = env.NOTIFICATIONS_PILOT_ENABLED?.trim() === 'true';
  const rawIds = env.NOTIFICATIONS_PILOT_USER_IDS ?? '';
  const allowedUserIds = new Set(
    rawIds
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  );
  return { enabled, allowedUserIds };
}

export function assertNotificationPilotConfig(
  env: NodeJS.ProcessEnv = process.env,
): NotificationPilotConfig {
  const config = parseNotificationPilotConfig(env);
  if (config.enabled && config.allowedUserIds.size === 0) {
    throw new Error(
      'NOTIFICATIONS_PILOT_USER_IDS must be non-empty when NOTIFICATIONS_PILOT_ENABLED=true.',
    );
  }
  return config;
}

export type RecipientResolution =
  | { status: 'matched'; userIds: string[] }
  | { status: 'pilot_disabled' }
  | { status: 'sync_pending'; reason: string }
  | { status: 'hold_for_review'; reason: string }
  | { status: 'ineligible' };

async function unionTrackedUsersForPosts(
  slave: PrismaClient,
  postIds: readonly string[],
  allowedUserIds: ReadonlySet<string>,
): Promise<string[]> {
  if (postIds.length === 0 || allowedUserIds.size === 0) return [];
  const allowList = [...allowedUserIds];
  const [saved, applied] = await Promise.all([
    slave.savedJob.findMany({
      where: {
        postId: { in: [...postIds] },
        authUserId: { in: allowList },
      },
      select: { authUserId: true },
    }),
    slave.appliedJob.findMany({
      where: {
        postId: { in: [...postIds] },
        authUserId: { in: allowList },
      },
      select: { authUserId: true },
    }),
  ]);
  const union = new Set<string>();
  for (const row of saved) union.add(row.authUserId);
  for (const row of applied) union.add(row.authUserId);
  return [...union].sort();
}

async function postIdsMatchingExamTracks(
  slave: PrismaClient,
  tracks: ReadonlySet<string>,
): Promise<string[]> {
  if (tracks.size === 0) return [];
  const candidates = await slave.post.findMany({
    where: { examKey: { not: null } },
    select: { id: true, examKey: true },
  });
  return candidates
    .filter((post) => {
      const canonical = canonicalizeExamKey(post.examKey);
      return canonical !== null && tracks.has(canonical);
    })
    .map((post) => post.id);
}

/**
 * Resolves eligible Saved + Applied user IDs for a NotificationOutboxEvent
 * strictly from the local Postgres database (`slave`). Never queries Neon.
 * Proves recipient readiness via `LocalSyncCheckpoint` (USER_JOB_TRACKING).
 */
export async function resolveEligibleRecipients(
  event: NotificationOutboxEvent,
  options: {
    slave: PrismaClient;
    env?: NodeJS.ProcessEnv;
  },
): Promise<RecipientResolution> {
  const { slave } = options;
  const pilot = assertNotificationPilotConfig(options.env ?? process.env);
  if (!pilot.enabled) {
    return { status: 'pilot_disabled' };
  }

  const checkpoint = await slave.localSyncCheckpoint.findUnique({
    where: { key: USER_JOB_TRACKING_CHECKPOINT_KEY },
    select: { syncedThrough: true },
  });
  if (
    !checkpoint ||
    checkpoint.syncedThrough.getTime() < event.createdAt.getTime()
  ) {
    return { status: 'sync_pending', reason: 'user_tracking_checkpoint_behind' };
  }

  if (
    event.eventType === 'ADMIT_CARD_PUBLISHED' ||
    event.eventType === 'RESULT_PUBLISHED' ||
    event.eventType === 'CITY_DETAILS_PUBLISHED'
  ) {
    if (!event.noticeId) {
      return { status: 'sync_pending', reason: 'missing_notice_reference' };
    }

    const notice = await slave.recruitmentUpdate.findUnique({
      where: { id: event.noticeId },
      select: {
        id: true,
        recruitmentId: true,
        scope: true,
        status: true,
        verifiedAt: true,
        updatedAt: true,
        posts: { select: { postId: true } },
      },
    });
    if (!notice) {
      return { status: 'sync_pending', reason: 'missing_local_notice' };
    }
    if (
      notice.status === 'DRAFT' &&
      notice.updatedAt.getTime() < event.createdAt.getTime()
    ) {
      return { status: 'sync_pending', reason: 'stale_local_notice' };
    }
    if (notice.status !== 'PUBLISHED' || !notice.verifiedAt) {
      return { status: 'ineligible' };
    }
    if (notice.scope === 'LIMITED_OR_UNRESOLVED') {
      return { status: 'hold_for_review', reason: 'unresolved_scope' };
    }
    if (notice.scope === 'POST_SCOPED') {
      const linkedPostIds = notice.posts.map((link) => link.postId);
      if (linkedPostIds.length === 0) {
        return { status: 'hold_for_review', reason: 'missing_post_links' };
      }
      const userIds = await unionTrackedUsersForPosts(
        slave,
        linkedPostIds,
        pilot.allowedUserIds,
      );
      return { status: 'matched', userIds };
    }

    const recruitmentPosts = await slave.post.findMany({
      where: { recruitmentId: notice.recruitmentId },
      select: { id: true },
    });
    const userIds = await unionTrackedUsersForPosts(
      slave,
      recruitmentPosts.map((p) => p.id),
      pilot.allowedUserIds,
    );
    return { status: 'matched', userIds };
  }

  if (
    event.eventType === 'PAPER_PUBLISHED' ||
    event.eventType === 'ANSWER_KEY_PUBLISHED'
  ) {
    if (!event.paperId) {
      return { status: 'sync_pending', reason: 'missing_paper_reference' };
    }
    const paper = await slave.examPaper.findUnique({
      where: { id: event.paperId },
      select: { id: true, examKey: true, isPublished: true, updatedAt: true },
    });
    if (!paper) {
      return { status: 'sync_pending', reason: 'missing_local_paper' };
    }
    if (
      !paper.isPublished &&
      paper.updatedAt.getTime() < event.createdAt.getTime()
    ) {
      return { status: 'sync_pending', reason: 'stale_local_paper' };
    }
    if (!paper.isPublished) return { status: 'ineligible' };
    const canonical = canonicalizeExamKey(paper.examKey);
    if (!canonical) return { status: 'matched', userIds: [] };
    const matchingPostIds = await postIdsMatchingExamTracks(
      slave,
      new Set([canonical]),
    );
    const userIds = await unionTrackedUsersForPosts(
      slave,
      matchingPostIds,
      pilot.allowedUserIds,
    );
    return { status: 'matched', userIds };
  }

  if (event.eventType === 'JOB_PUBLISHED') {
    if (!event.postId) {
      return { status: 'sync_pending', reason: 'missing_post_reference' };
    }
    const post = await slave.post.findUnique({
      where: { id: event.postId },
      select: {
        id: true,
        examKey: true,
        publishedAt: true,
        source: { select: { fetchedAt: true } },
      },
    });
    if (!post) {
      return { status: 'sync_pending', reason: 'missing_local_post' };
    }
    if (
      !post.publishedAt &&
      post.source.fetchedAt.getTime() < event.createdAt.getTime()
    ) {
      return { status: 'sync_pending', reason: 'stale_local_post' };
    }
    if (!post.publishedAt) return { status: 'ineligible' };
    const tracks = matchingExamTracksForJob(post.examKey);
    if (tracks.size === 0) return { status: 'matched', userIds: [] };
    const matchingPostIds = await postIdsMatchingExamTracks(slave, tracks);
    const userIds = await unionTrackedUsersForPosts(
      slave,
      matchingPostIds,
      pilot.allowedUserIds,
    );
    return { status: 'matched', userIds };
  }

  return { status: 'ineligible' };
}

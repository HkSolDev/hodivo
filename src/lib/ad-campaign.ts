import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { AD_SIZES } from '../../lib/advertise/ad-sizes.js';
import {
  MIN_CAMPAIGN_BUDGET_PAISE,
  VIEW_COST_PAISE,
} from '../../lib/advertise/campaign-budget.js';
import { prisma, prismaRead } from '../db.js';
import { publishAdvertiserChanges } from './ad-replica.js';
import { recordSyncOutbox } from './sync-outbox.js';
import { lockOwnedCampaign } from './ad-campaign-reservation.js';
import { decodeJpegDataUrl } from './ad-draft.js';
import {
  adArtworkDirectory,
  adUuid,
  copyAdDraftArtworkToCampaign,
  currentArtworkFile,
  FIRST_CAMPAIGN_FILE,
  isArtworkFile,
  readAdCampaignArtwork,
  removeAdArtworkRevision,
} from './ad-artwork.js';
import { campaignUsesWallet, isAdWalletEnabled } from './ads/campaign-funds.js';
import { findUsableDraft, lockUnchangedDraft } from './ads/usable-draft.js';

export function parseCampaignRequest(body: unknown) {
  if (!body || typeof body !== 'object' || Object.keys(body).length !== 2)
    return null;
  if (!('draftId' in body) || !('budgetPaise' in body)) return null;
  const { draftId, budgetPaise } = body;
  if (typeof draftId !== 'string' || !adUuid.test(draftId)) return null;
  if (
    typeof budgetPaise !== 'number' ||
    !Number.isSafeInteger(budgetPaise) ||
    budgetPaise < MIN_CAMPAIGN_BUDGET_PAISE
  )
    return null;
  return { draftId, budgetPaise };
}

type CampaignInput = NonNullable<ReturnType<typeof parseCampaignRequest>>;

type CampaignSummaryRow = {
  id: string;
  draftId: string;
  creative: unknown;
  budgetPaise: bigint;
  fundedPaise: bigint;
  spentPaise: bigint;
  qualifiedViews?: number;
  qualifiedClicks?: number;
  deliveryState?: string;
  pausedAt?: Date | null;
  rejectedReason?: string | null;
  artworkRemovedAt?: Date | null;
  razorpayOrderId: string | null;
  paymentOrder: { providerOrderId: string | null } | null;
};

export const validAdSizes = new Set<string>(AD_SIZES.map(({ id }) => id));

// Caps URL length at 2048 chars (common browser/proxy limit) and allows only
// credential-free https: URLs so preview links stay safe to render.
function safeHttpsDestination(value: unknown): {
  destinationUrl: string;
  destinationHostname: string;
} {
  if (typeof value !== 'string')
    return { destinationUrl: '', destinationHostname: '' };
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048)
    return { destinationUrl: '', destinationHostname: '' };
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    ) {
      return { destinationUrl: '', destinationHostname: '' };
    }
    return {
      destinationUrl: trimmed,
      destinationHostname: parsed.hostname,
    };
  } catch {
    return { destinationUrl: '', destinationHostname: '' };
  }
}

// Builds the UI-safe campaign summary. checkoutStarted is true only when a real
// Razorpay order ID exists — either on paymentOrder.providerOrderId or, for
// backward compatibility, on legacy razorpayOrderId (not on a preparing/rejected
// reservation row) — so /confirm is only offered when an order can be checked.
export function campaignSummary(row: CampaignSummaryRow) {
  const creative = row.creative;
  const headline =
    creative &&
    typeof creative === 'object' &&
    'headline' in creative &&
    typeof creative.headline === 'string'
      ? creative.headline
      : 'Campaign';
  const deliveryState =
    row.deliveryState === 'paused' || row.deliveryState === 'rejected'
      ? row.deliveryState
      : ('active' as const);
  return {
    id: row.id,
    draftId: row.draftId,
    headline,
    budgetPaise: Number(row.budgetPaise),
    fundedPaise: Number(row.fundedPaise),
    spentPaise: Number(row.spentPaise),
    qualifiedViews: row.qualifiedViews ?? 0,
    qualifiedClicks: row.qualifiedClicks ?? 0,
    remainingPaise: Number(row.fundedPaise - row.spentPaise),
    checkoutStarted:
      row.razorpayOrderId !== null ||
      Boolean(row.paymentOrder?.providerOrderId),
    status:
      row.fundedPaise > 0n
        ? ('funded' as const)
        : ('awaiting-payment' as const),
    deliveryState,
    pausedAt: row.pausedAt ? row.pausedAt.toISOString() : null,
    rejectedReason:
      deliveryState === 'rejected' ? (row.rejectedReason ?? null) : null,
    // Set while an image ad needs a new image before it can run again.
    artworkRemovedAt:
      row.artworkRemovedAt && currentArtworkFile(creative)
        ? row.artworkRemovedAt.toISOString()
        : null,
  };
}

// Extends campaignSummary with sanitized creative metadata so owners can
// preview their saved campaign without exposing full storage paths or unsafe URLs.
export function campaignDetail(row: CampaignSummaryRow) {
  const creative =
    row.creative &&
    typeof row.creative === 'object' &&
    !Array.isArray(row.creative)
      ? (row.creative as Record<string, unknown>)
      : null;
  const format =
    creative?.format === 'image' ? ('image' as const) : ('text' as const);
  const rawSizes = Array.isArray(creative?.sizes) ? creative.sizes : [];
  const sizes = Array.from(
    new Set(
      rawSizes.filter(
        (size): size is string =>
          typeof size === 'string' && validAdSizes.has(size),
      ),
    ),
  );
  const artworkRevision = currentArtworkFile(creative);
  const businessName =
    typeof creative?.businessName === 'string' ? creative.businessName : '';
  const description =
    typeof creative?.description === 'string' ? creative.description : '';
  const { destinationUrl, destinationHostname } = safeHttpsDestination(
    creative?.destinationUrl,
  );
  return {
    ...campaignSummary(row),
    format,
    sizes,
    hasArtwork: artworkRevision !== null,
    artworkRevision,
    businessName,
    description,
    destinationUrl,
    destinationHostname,
  };
}

// Lists the advertiser's campaigns from the read replica, including the linked
// paymentOrder's providerOrderId so checkoutStarted reflects real Razorpay orders.
export async function listLocalCampaigns(authUserId: string) {
  const campaigns = await prismaRead.adCampaign.findMany({
    where: { authUserId, deletedAt: null },
    include: { paymentOrder: { select: { providerOrderId: true } } },
    orderBy: { updatedAt: 'desc' },
  });
  return campaigns.map(campaignSummary);
}

// Loads a single campaign owned by authUserId from the read replica for private
// preview, returning null when the ID is malformed or not owned by the caller.
export async function getLocalCampaignDetail(
  authUserId: string,
  campaignId: string,
) {
  if (!adUuid.test(campaignId)) return null;
  const row = await prismaRead.adCampaign.findFirst({
    where: { id: campaignId, authUserId, deletedAt: null },
    include: { paymentOrder: { select: { providerOrderId: true } } },
  });
  if (!row) return null;
  return {
    ...campaignDetail(row),
    // The screen must not promise a refund to the balance that pause or delete
    // would refuse, so it asks the same rule they use.
    ...(isAdWalletEnabled() && {
      usesWallet: await campaignUsesWallet(prisma, row.id, row),
    }),
  };
}

// The file to serve: the revision an image URL names, which outlives later edits,
// or the current image for a URL without one. Reads stay in the campaign's folder.
function requestedArtworkFile(creative: unknown, revision: unknown) {
  if (revision !== undefined)
    return isArtworkFile('campaign', revision) ? revision : null;
  return currentArtworkFile(creative);
}

// Reads, parses, and decodes a single JPEG size variant from campaign artwork
// storage. allowFallback is enabled only on public delivery so existing
// single-variant live campaigns keep rendering instead of 404ing while owner
// and admin lookups remain exact.
async function readAndDecodeCampaignArtwork(
  authUserId: string,
  campaignId: string,
  file: string,
  size: string,
  allowFallback = false,
): Promise<Buffer | null> {
  let rawJson: string;
  try {
    rawJson = await readAdCampaignArtwork(authUserId, campaignId, file);
  } catch (err) {
    const code =
      err instanceof Error && 'code' in err
        ? (err as NodeJS.ErrnoException).code
        : undefined;
    if (code !== 'ENOENT') {
      console.warn(
        JSON.stringify({
          event: 'ad_campaign_artwork_read_failed',
          campaignId,
          size,
        }),
      );
    }
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    console.warn(
      JSON.stringify({
        event: 'ad_campaign_artwork_invalid',
        campaignId,
        size,
        reason: 'invalid_json',
      }),
    );
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    console.warn(
      JSON.stringify({
        event: 'ad_campaign_artwork_invalid',
        campaignId,
        size,
        reason: 'invalid_shape',
      }),
    );
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const exact = decodeJpegDataUrl(record[size]);
  if (exact) return exact;

  if (allowFallback) {
    for (const { id } of AD_SIZES) {
      if (id === size) continue;
      const fallback = decodeJpegDataUrl(record[id]);
      if (fallback) {
        console.warn(
          JSON.stringify({
            event: 'ad_campaign_artwork_fallback',
            campaignId,
            requestedSize: size,
            fallbackSize: id,
          }),
        );
        return fallback;
      }
    }
  }

  console.warn(
    JSON.stringify({
      event: 'ad_campaign_artwork_invalid',
      campaignId,
      size,
      reason: 'missing_variants',
    }),
  );
  return null;
}

// Reads and validates a single JPEG size variant from the owner's campaign
// artwork snapshot, returning null when missing, unowned, or invalid.
export async function getLocalCampaignArtwork(
  authUserId: string,
  campaignId: string,
  size: string,
  revision?: unknown,
): Promise<Buffer | null> {
  if (!adUuid.test(campaignId) || !validAdSizes.has(size)) return null;
  const row = await prismaRead.adCampaign.findFirst({
    where: { id: campaignId, authUserId, deletedAt: null },
    select: { creative: true },
  });
  const file = row && requestedArtworkFile(row.creative, revision);
  if (!file) return null;
  return readAndDecodeCampaignArtwork(authUserId, campaignId, file, size);
}

// Reads and validates a single JPEG size variant for operator moderation,
// looking up the campaign owner from the read replica without an authUserId filter.
export async function getAdminCampaignArtwork(
  campaignId: string,
  size: string,
  revision?: unknown,
): Promise<Buffer | null> {
  if (!adUuid.test(campaignId) || !validAdSizes.has(size)) return null;
  const row = await prismaRead.adCampaign.findFirst({
    where: { id: campaignId, deletedAt: null },
    select: { authUserId: true, creative: true },
  });
  const file = row && requestedArtworkFile(row.creative, revision);
  if (!file) return null;
  return readAndDecodeCampaignArtwork(row.authUserId, campaignId, file, size);
}

/**
 * Reads a public JPEG artwork variant for an active, non-deleted campaign with
 * enough remaining balance for at least one view and matching creative size.
 */
export async function getPublicCampaignArtwork(
  campaignId: string,
  size: string,
  revision?: unknown,
): Promise<Buffer | null> {
  if (!adUuid.test(campaignId) || !validAdSizes.has(size)) return null;
  const row = await prismaRead.adCampaign.findFirst({
    where: { id: campaignId, deliveryState: 'active', deletedAt: null },
    select: {
      authUserId: true,
      creative: true,
      fundedPaise: true,
      spentPaise: true,
    },
  });
  if (!row || row.fundedPaise - row.spentPaise < BigInt(VIEW_COST_PAISE)) {
    return null;
  }
  const file = requestedArtworkFile(row.creative, revision);
  if (!file) return null;
  if (file === requestedArtworkFile(row.creative, undefined)) {
    const sizes =
      row.creative &&
      typeof row.creative === 'object' &&
      !Array.isArray(row.creative) &&
      'sizes' in row.creative
        ? row.creative.sizes
        : null;
    if (!Array.isArray(sizes) || !sizes.includes(size)) return null;
  } else {
    // A replaced image is public only while a delivery that showed it is open;
    // it may never have been shown. Deliveries exist only on the primary.
    const shown = await prisma.adDelivery.findFirst({
      where: { campaignId, artworkFile: file, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (!shown) return null;
  }
  return readAndDecodeCampaignArtwork(
    row.authUserId,
    campaignId,
    file,
    size,
    true,
  );
}

// Lists non-deleted campaigns for operator moderation from the read replica,
// including owner email and rejection timestamp alongside sanitized details.
export async function listAdminAdCampaigns(limit: number, offset: number) {
  const where = { deletedAt: null };
  const [rows, total] = await Promise.all([
    prismaRead.adCampaign.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: limit,
      skip: offset,
      include: {
        paymentOrder: { select: { providerOrderId: true } },
        authUser: { select: { email: true } },
      },
    }),
    prismaRead.adCampaign.count({ where }),
  ]);

  const items = rows.map((row) => ({
    ...campaignDetail(row),
    ownerEmail: row.authUser.email,
    rejectedAt: row.rejectedAt ? row.rejectedAt.toISOString() : null,
  }));

  return { items, total, limit, offset };
}

// A campaign that was never saved holds only its first image, under a new ID that
// nothing else uses, so its folder can go too.
async function removeUnsavedArtwork(authUserId: string, id: string) {
  await removeAdArtworkRevision(
    'campaign',
    authUserId,
    id,
    FIRST_CAMPAIGN_FILE,
  );
  await rm(adArtworkDirectory('campaign', authUserId, id), {
    recursive: true,
    force: true,
  });
}

// After a DB transaction throws, deletes the copied campaign artwork only if the primary DB
// confirms the campaign row was not saved; leaves it alone if saved or if the check fails.
async function cleanupUncommittedCampaignArtwork(
  authUserId: string,
  id: string,
) {
  let existing: { id: string } | null;
  try {
    existing = await prisma.adCampaign.findUnique({
      where: { id },
      select: { id: true },
    });
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'ad_campaign_cleanup_check_failed',
        campaignId: id,
        err: err instanceof Error ? err.message : String(err),
      }),
    );
    return;
  }
  if (existing) return;
  try {
    await removeUnsavedArtwork(authUserId, id);
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'ad_campaign_cleanup_failed',
        campaignId: id,
        err: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

// Reuses an existing campaign if present, copies draft artwork before opening the DB
// transaction, then re-checks the draft row inside the transaction so stale or changed
// drafts cannot be saved.
export async function saveLocalCampaign(
  authUserId: string,
  input: CampaignInput,
) {
  const { draftId } = input;
  const budgetPaise = BigInt(input.budgetPaise);
  const where = { authUserId_draftId: { authUserId, draftId } };
  const current = await prisma.adCampaign.findUnique({ where });
  // Updates an existing campaign's budget while locked, unless any payment
  // reservation or money already exists so the amounts stay consistent.
  async function updateBudget(id: string) {
    const result = await prisma.$transaction(async (transaction) => {
      const locked = await lockOwnedCampaign(transaction, authUserId, id);
      if (!locked || locked.deletedAt) return null;
      const campaign = await transaction.adCampaign.findUniqueOrThrow({
        where: { id },
        include: { paymentOrder: { select: { providerOrderId: true } } },
      });
      // Money already in the campaign means only the budget route may change it.
      if (
        locked.fundedPaise > 0n ||
        locked.razorpayOrderId ||
        campaign.paymentOrder
      )
        return campaignSummary(campaign);

      const updated = await transaction.adCampaign.update({
        where: { id },
        data: { budgetPaise },
        include: { paymentOrder: { select: { providerOrderId: true } } },
      });
      await recordSyncOutbox(transaction, 'ADVERTISER', authUserId);
      return campaignSummary(updated);
    });
    if (result) await publishAdvertiserChanges(authUserId);
    return result;
  }
  if (current) return updateBudget(current.id);

  // Fast-path check before copying artwork; the draft is re-checked inside the
  // transaction below to prevent stale snapshots if the draft changed during the copy.
  const draft = await findUsableDraft(authUserId, draftId);
  if (!draft) return null;

  const id = randomUUID();
  const { artworkKey } = draft;
  const hasArtwork = artworkKey !== null;
  if (artworkKey) {
    await copyAdDraftArtworkToCampaign(authUserId, draftId, artworkKey, id);
  }

  // A concurrent request reuses the winning snapshot. Never delete after an ambiguous DB failure.
  let outcome;
  try {
    outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.adCampaign.findUnique({ where });
      if (existing) {
        return { kind: 'existing' as const, campaign: existing };
      }

      if (
        !(await lockUnchangedDraft(tx, authUserId, draftId, draft.updatedAt))
      ) {
        return { kind: 'stale' as const };
      }

      const saved = await tx.adCampaign.upsert({
        where,
        create: {
          id,
          authUserId,
          draftId,
          budgetPaise,
          creative: draft.campaignCreative,
        },
        update: {},
      });
      if (saved.id === id) await recordSyncOutbox(tx, 'ADVERTISER', authUserId);
      return { kind: 'saved' as const, campaign: saved };
    });
  } catch (err) {
    if (hasArtwork) {
      await cleanupUncommittedCampaignArtwork(authUserId, id);
    }
    throw err;
  }

  if (outcome.kind === 'stale') {
    if (hasArtwork) {
      await removeUnsavedArtwork(authUserId, id).catch(() => {});
    }
    return null;
  }

  if (outcome.kind === 'existing' || outcome.campaign.id !== id) {
    if (hasArtwork) {
      await removeUnsavedArtwork(authUserId, id).catch(() => {});
    }
    return updateBudget(outcome.campaign.id);
  }

  await publishAdvertiserChanges(authUserId);
  return campaignSummary({ ...outcome.campaign, paymentOrder: null });
}

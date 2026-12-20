import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MIN_CAMPAIGN_BUDGET_PAISE } from '../../lib/advertise/campaign-budget.js';
import { prisma, prismaRead } from '../db.js';
import { publishAdvertiserChanges } from './ad-replica.js';
import { recordSyncOutbox } from './sync-outbox.js';
import { lockOwnedCampaign } from './ad-campaign-reservation.js';
import { adArtworkDirectory, adUuid, getAdDraftCutoff } from './ad-artwork.js';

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

export function campaignSummary(row: {
  id: string;
  draftId: string;
  creative: unknown;
  budgetPaise: bigint;
  fundedPaise: bigint;
  spentPaise: bigint;
  razorpayOrderId: string | null;
}) {
  const creative = row.creative;
  const headline =
    creative &&
    typeof creative === 'object' &&
    'headline' in creative &&
    typeof creative.headline === 'string'
      ? creative.headline
      : 'Campaign';
  return {
    id: row.id,
    draftId: row.draftId,
    headline,
    budgetPaise: Number(row.budgetPaise),
    fundedPaise: Number(row.fundedPaise),
    spentPaise: Number(row.spentPaise),
    remainingPaise: Number(row.fundedPaise - row.spentPaise),
    checkoutStarted: row.razorpayOrderId !== null,
    status:
      row.fundedPaise > 0n
        ? ('funded' as const)
        : ('awaiting-payment' as const),
  };
}

export async function listLocalCampaigns(authUserId: string) {
  const campaigns = await prismaRead.adCampaign.findMany({
    where: { authUserId },
    orderBy: { updatedAt: 'desc' },
  });
  return campaigns.map(campaignSummary);
}

export async function saveLocalCampaign(
  authUserId: string,
  input: CampaignInput,
) {
  const { draftId } = input;
  const budgetPaise = BigInt(input.budgetPaise);
  const where = { authUserId_draftId: { authUserId, draftId } };
  const current = await prisma.adCampaign.findUnique({ where });
  async function updateBudget(id: string) {
    const result = await prisma.$transaction(async (transaction) => {
      const locked = await lockOwnedCampaign(transaction, authUserId, id);
      if (!locked) return null;
      const campaign = await transaction.adCampaign.findUniqueOrThrow({
        where: { id },
        include: { paymentOrder: { select: { id: true } } },
      });
      if (locked.razorpayOrderId || campaign.paymentOrder)
        return campaignSummary(campaign);

      const updated = await transaction.adCampaign.update({
        where: { id },
        data: { budgetPaise },
      });
      await recordSyncOutbox(transaction, 'ADVERTISER', authUserId);
      return campaignSummary(updated);
    });
    if (result) await publishAdvertiserChanges(authUserId);
    return result;
  }
  if (current) return updateBudget(current.id);

  const draft = await prisma.adDraft.findFirst({
    where: {
      authUserId,
      draftId,
      submittedAt: null,
      artworkRemovedAt: null,
      updatedAt: { gt: getAdDraftCutoff() },
    },
    select: { creative: true },
  });
  const creative = draft?.creative;
  if (!creative || typeof creative !== 'object' || Array.isArray(creative))
    return null;

  const id = randomUUID();
  const directory = adArtworkDirectory('campaign', authUserId, id);
  const { artworkKey, ...details } = creative;
  const hasArtwork = creative.format === 'image';
  if (hasArtwork) {
    if (typeof artworkKey !== 'string' || !adUuid.test(artworkKey)) return null;
    const artwork = await readFile(
      join(adArtworkDirectory('draft', authUserId, draftId), artworkKey),
    );
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(join(directory, 'artwork.json'), artwork, {
      flag: 'wx',
      mode: 0o600,
    });
  }

  // A concurrent request reuses the winning snapshot. Never delete after an ambiguous DB failure.
  const campaign = await prisma.$transaction(async (tx) => {
    const saved = await tx.adCampaign.upsert({
      where,
      create: {
        id,
        authUserId,
        draftId,
        budgetPaise,
        creative: { ...details, hasArtwork },
      },
      update: {},
    });
    if (saved.id === id) await recordSyncOutbox(tx, 'ADVERTISER', authUserId);
    return saved;
  });
  if (campaign.id === id) await publishAdvertiserChanges(authUserId);
  if (hasArtwork && campaign.id !== id)
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  return campaign.id === id
    ? campaignSummary(campaign)
    : updateBudget(campaign.id);
}

import {
  hodivoDirectSize,
  type HodivoDirectPlacement,
} from '../../lib/advertise/ad-placements.js';
import type { AdSizeId } from '../../lib/advertise/ad-sizes.js';
import { VIEW_COST_PAISE } from '../../lib/advertise/campaign-budget.js';
import { prisma, prismaRead } from '../db.js';
import {
  issueAdDelivery,
  recordAdDeliveryEvent,
} from './ad-delivery-ledger.js';

export const STOP_WORDS: ReadonlySet<string> = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'are',
  'was',
  'your',
  'all',
  'india',
  'job',
  'jobs',
  'exam',
  'exams',
  'paper',
  'papers',
  'pdf',
  'apply',
  'online',
  'view',
  'more',
  'latest',
  'new',
  'free',
  'test',
  'tests',
  'mock',
  'download',
  'official',
]);

export type EligibleCampaignRow = {
  id: string;
  creative: unknown;
  fundedPaise: bigint;
  spentPaise: bigint;
};

type PlainRecord = Record<string, unknown>;

function readPlainRecord(value: unknown): PlainRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as PlainRecord;
}

function parseHttpsDestination(value: unknown): URL | null {
  if (typeof value !== 'string') return null;
  const parsed = URL.parse(value);
  if (!parsed || parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  return parsed;
}

/** Tokenizes context or ad text into deduplicated lowercase alphanumeric terms. */
export function tokenizeContext(text: unknown): string[] {
  if (typeof text !== 'string') return [];
  const matches = text
    .slice(0, 200)
    .toLowerCase()
    .match(/[a-z0-9]{3,}/g);
  if (!matches) return [];
  const tokens = new Set<string>();
  for (const token of matches) {
    if (!STOP_WORDS.has(token)) tokens.add(token);
  }
  return [...tokens];
}

function isEligibleForSize(
  row: EligibleCampaignRow,
  size: AdSizeId,
): row is EligibleCampaignRow & { creative: PlainRecord } {
  if (row.fundedPaise - row.spentPaise < BigInt(VIEW_COST_PAISE)) return false;
  const creative = readPlainRecord(row.creative);
  if (!creative) return false;
  if (!Array.isArray(creative.sizes) || !creative.sizes.includes(size))
    return false;
  if (creative.format === 'image' && creative.hasArtwork !== true) return false;
  if (
    typeof creative.headline !== 'string' ||
    creative.headline.trim().length === 0
  )
    return false;
  if (!parseHttpsDestination(creative.destinationUrl)) return false;
  return true;
}

/** Filters eligible campaigns for a size and selects one, preferring keyword overlap. */
export function pickEligibleCampaign(
  candidates: EligibleCampaignRow[],
  size: AdSizeId,
  contextText?: unknown,
): EligibleCampaignRow | null {
  const eligible = candidates.filter((row) => isEligibleForSize(row, size));
  if (eligible.length === 0) return null;
  if (eligible.length === 1) return eligible[0];

  const contextTokens = tokenizeContext(contextText);
  if (contextTokens.length === 0) {
    return eligible[Math.floor(Math.random() * eligible.length)];
  }

  let maxScore = -1;
  let topCandidates: EligibleCampaignRow[] = [];
  for (const candidate of eligible) {
    const creative = candidate.creative;
    const adText = [
      typeof creative.headline === 'string' ? creative.headline : '',
      typeof creative.description === 'string' ? creative.description : '',
      typeof creative.businessName === 'string' ? creative.businessName : '',
    ].join(' ');
    const adTokenSet = new Set(tokenizeContext(adText));
    let score = 0;
    for (const token of contextTokens) {
      if (adTokenSet.has(token)) score++;
    }
    if (score > maxScore) {
      maxScore = score;
      topCandidates = [candidate];
    } else if (score === maxScore) {
      topCandidates.push(candidate);
    }
  }

  return topCandidates[Math.floor(Math.random() * topCandidates.length)];
}

// Reserve 25% of direct ad slot requests for Hodivo's own promo ("Advertise from ₹1")
// (Hemant's 2026-12-25 Option B decision) so new advertisers keep seeing the CTA even
// when paid campaigns are active, without issuing a delivery or deducting any balance.
export const HOUSE_PROMO_SHARE = 0.25;

/** Selects an eligible direct campaign for a placement and issues a delivery token. */
export async function placeDirectAd(
  placement: HodivoDirectPlacement,
  contextText?: unknown,
  random: () => number = Math.random,
) {
  if (random() < HOUSE_PROMO_SHARE) return null;
  const size = hodivoDirectSize(placement);
  const candidates = await prismaRead.adCampaign.findMany({
    where: { deliveryState: 'active', deletedAt: null },
    select: {
      id: true,
      creative: true,
      fundedPaise: true,
      spentPaise: true,
    },
  });

  const selected = pickEligibleCampaign(candidates, size, contextText);
  if (!selected) return null;

  const creative = readPlainRecord(selected.creative);
  if (!creative || typeof creative.headline !== 'string') return null;

  const delivery = await issueAdDelivery(
    selected.id,
    placement,
    new Date(Date.now() + 30 * 60_000),
  );
  if (!delivery) return null;

  return {
    deliveryId: delivery.id,
    size,
    imageUrl:
      creative.hasArtwork === true && creative.format === 'image'
        ? `/api/ad-delivery/media/${selected.id}/${size}`
        : null,
    headline: creative.headline,
    description:
      typeof creative.description === 'string' ? creative.description : '',
    businessName:
      typeof creative.businessName === 'string' ? creative.businessName : '',
    // Host only: the full link may carry tracking values the page need not see.
    destinationHostname:
      parseHttpsDestination(creative.destinationUrl)?.hostname ?? '',
  };
}

export type DirectAdEventResult = NonNullable<
  Awaited<ReturnType<typeof recordAdDeliveryEvent>>
> & { destination?: string };

/** Records a direct ad view or click and resolves validated click destinations. */
export async function recordDirectAdEvent(
  deliveryId: string,
  event: 'view' | 'click',
): Promise<DirectAdEventResult | null> {
  const result = await recordAdDeliveryEvent(deliveryId, event);
  if (!result) return null;
  if (event === 'view') return result;

  if (result.deliveryState === 'rejected') {
    return { ...result, destination: undefined };
  }

  const campaign = await prisma.adCampaign.findUnique({
    where: { id: result.campaignId },
    select: { creative: true },
  });
  const parsed = parseHttpsDestination(
    readPlainRecord(campaign?.creative)?.destinationUrl,
  );
  if (!parsed) {
    return { ...result, destination: undefined };
  }

  return { ...result, destination: parsed.href };
}

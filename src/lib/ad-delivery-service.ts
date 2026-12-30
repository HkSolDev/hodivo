import { createHash } from 'node:crypto';
import {
  hodivoDirectSize,
  type HodivoDirectPlacement,
} from '../../lib/advertise/ad-placements.js';
import {
  adRotationIndex,
  type AdRotation,
} from '../../lib/advertise/ad-rotation.js';
import { VIEW_COST_PAISE } from '../../lib/advertise/campaign-budget.js';
import { prismaRead } from '../db.js';
import { campaignArtworkFile } from './ad-artwork.js';
import {
  issueAdDelivery,
  recordAdDeliveryEvent,
} from './ad-delivery-ledger.js';
import {
  deliveryDestination,
  parseHttpsDestination,
} from './ads/delivery-destination.js';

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

function isShowable(
  row: EligibleCampaignRow,
): row is EligibleCampaignRow & { creative: PlainRecord } {
  if (row.fundedPaise - row.spentPaise < BigInt(VIEW_COST_PAISE)) return false;
  const creative = readPlainRecord(row.creative);
  if (!creative) return false;
  if (creative.format === 'image' && creative.hasArtwork !== true) return false;
  if (
    typeof creative.headline !== 'string' ||
    creative.headline.trim().length === 0
  )
    return false;
  if (!parseHttpsDestination(creative.destinationUrl)) return false;
  return true;
}

// The same seed gives the same shuffled order to every slot of a page view.
function takeTurn(
  rows: EligibleCampaignRow[],
  rotation?: AdRotation,
): EligibleCampaignRow {
  if (!rotation) return rows[Math.floor(Math.random() * rows.length)];
  const shuffled = rows
    .map((row) => ({
      row,
      key: createHash('sha256')
        .update(`${rotation.seed}:${row.id}`)
        .digest('hex'),
    }))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  return shuffled[adRotationIndex(rotation, shuffled.length)].row;
}

/** Picks one showable campaign, preferring keyword overlap. */
export function pickEligibleCampaign(
  candidates: EligibleCampaignRow[],
  contextText?: unknown,
  rotation?: AdRotation,
): EligibleCampaignRow | null {
  const eligible = candidates.filter(isShowable);
  if (eligible.length === 0) return null;
  if (eligible.length === 1) return eligible[0];

  const contextTokens = tokenizeContext(contextText);
  if (contextTokens.length === 0) return takeTurn(eligible, rotation);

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

  return takeTurn(topCandidates, rotation);
}

// Reserve 25% of direct ad slot requests for Hodivo's own promo ("Advertise from ₹1")
// (Hemant's 2026-12-25 Option B decision) so new advertisers keep seeing the CTA even
// when paid campaigns are active, without issuing a delivery or deducting any balance.
export const HOUSE_PROMO_SHARE = 0.25;

/** Selects an eligible direct campaign for a placement and issues a delivery token. */
export async function placeDirectAd(
  placement: HodivoDirectPlacement,
  contextText?: unknown,
  rotation?: AdRotation,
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

  const selected = pickEligibleCampaign(candidates, contextText, rotation);
  if (!selected) return null;

  const creative = readPlainRecord(selected.creative);
  if (!creative || typeof creative.headline !== 'string') return null;

  const artworkFile =
    creative.hasArtwork === true && creative.format === 'image'
      ? campaignArtworkFile(creative)
      : undefined;
  const delivery = await issueAdDelivery(
    selected.id,
    placement,
    new Date(Date.now() + 30 * 60_000),
    {
      destinationUrl: parseHttpsDestination(creative.destinationUrl)?.href,
      artworkFile,
    },
  );
  if (!delivery) return null;

  return {
    deliveryId: delivery.id,
    size,
    imageUrl: artworkFile
      ? `/api/ad-delivery/media/${selected.id}/${size}?v=${artworkFile}`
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

  return { ...result, destination: await deliveryDestination(deliveryId) };
}

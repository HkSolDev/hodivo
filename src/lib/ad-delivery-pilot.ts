import { prisma, prismaRead } from '../db.js';
import { parseAdDraft } from './ad-draft.js';
import { campaignArtworkFile, readAdCampaignArtwork } from './ad-artwork.js';
import {
  issueAdDelivery,
  recordAdDeliveryEvent,
} from './ad-delivery-ledger.js';

export function isIsolatedAdDeliveryDatabase(env: NodeJS.ProcessEnv) {
  // The local HTTP origin does not prove the database is local.
  return [env.DATABASE_URL, env.SLAVE_DATABASE_URL].every((value, index) => {
    const url = value && URL.parse(value);
    return (
      url &&
      (url.protocol === 'postgresql:' || url.protocol === 'postgres:') &&
      url.hostname === '127.0.0.1' &&
      url.port === String(55432 + index) &&
      url.pathname === '/hodivo'
    );
  });
}

function readCreative(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export async function placePilotAd(campaignId: string, placement: string) {
  const campaign = await prismaRead.adCampaign.findUnique({
    where: { id: campaignId },
    select: {
      authUserId: true,
      creative: true,
      fundedPaise: true,
      spentPaise: true,
    },
  });
  if (!campaign || campaign.fundedPaise <= campaign.spentPaise) return null;
  const creative = readCreative(campaign.creative);
  if (!creative) return null;
  const {
    hasArtwork,
    format,
    headline,
    destinationUrl,
    description,
    businessName,
    sizes,
  } = creative;
  const size = placement === 'home-bottom' ? 'wide' : 'compact';
  if (!Array.isArray(sizes) || !sizes.includes(size)) return null;

  let artwork: unknown = {};
  if (hasArtwork) {
    try {
      artwork = JSON.parse(
        await readAdCampaignArtwork(
          campaign.authUserId,
          campaignId,
          campaignArtworkFile(creative),
        ),
      );
    } catch {
      return null;
    }
  }
  const validated = parseAdDraft({
    format,
    headline,
    destinationUrl,
    description,
    businessName,
    sizes,
    artwork,
  });
  if (!validated || (validated.format === 'image' && !validated.artwork[size]))
    return null;

  const delivery = await issueAdDelivery(
    campaignId,
    placement,
    new Date(Date.now() + 30 * 60_000),
  );
  if (!delivery) return null;
  return {
    deliveryId: delivery.id,
    imageUrl: validated.artwork[size] ?? null,
    headline: validated.headline,
    description: validated.description,
    businessName: validated.businessName,
  };
}

export async function recordPilotAd(
  deliveryId: string,
  event: 'view' | 'click',
  campaignId: string,
) {
  if (event === 'view')
    return recordAdDeliveryEvent(deliveryId, event, campaignId);

  const campaign = await prisma.adCampaign.findUnique({
    where: { id: campaignId },
    select: { creative: true },
  });
  const rawDestination = readCreative(campaign?.creative)?.destinationUrl;
  if (typeof rawDestination !== 'string') return null;
  const destination = URL.parse(rawDestination);
  if (
    destination?.protocol !== 'https:' ||
    destination.username ||
    destination.password
  )
    return null;
  const result = await recordAdDeliveryEvent(deliveryId, event, campaignId);
  return result && { ...result, destination: destination.href };
}

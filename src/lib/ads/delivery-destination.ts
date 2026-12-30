import { prisma } from '../../db.js';
import { adUuid } from '../ad-artwork.js';

export function parseHttpsDestination(value: unknown): URL | null {
  if (typeof value !== 'string') return null;
  const parsed = URL.parse(value);
  if (!parsed || parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  return parsed;
}

// The link of the ad this visitor saw, even if the ad was edited since.
export async function deliveryDestination(
  deliveryId: string,
): Promise<string | undefined> {
  if (!adUuid.test(deliveryId)) return undefined;
  const delivery = await prisma.adDelivery.findUnique({
    where: { id: deliveryId },
    select: {
      destinationUrl: true,
      campaign: { select: { creative: true } },
    },
  });
  const creative = delivery?.campaign.creative;
  const current =
    creative && typeof creative === 'object' && !Array.isArray(creative)
      ? creative.destinationUrl
      : null;
  return parseHttpsDestination(delivery?.destinationUrl ?? current)?.href;
}

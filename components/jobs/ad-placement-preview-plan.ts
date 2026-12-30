export type AdPreviewPlacement = 'sidebar' | 'inline' | 'bottom';
export type HomeFeedColumnType = 'job' | 'result' | 'admit-card';

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
export const HOME_FEED_AD_EVERY = 4;
const MAX_EXAM_UPDATES_ADS = 3;

export function isLocalAdPreviewEnabled({
  nodeEnv = process.env.NODE_ENV,
  hostname,
  search,
}: {
  nodeEnv?: string;
  hostname?: string;
  search?: string;
}): boolean {
  if (nodeEnv === 'production') return false;
  if (!hostname || !LOCALHOST_HOSTNAMES.has(hostname.toLowerCase())) {
    return false;
  }
  return new URLSearchParams(search ?? '').get('previewAd') !== '0';
}

export function shouldRenderAdPreviewSlot({
  placement,
  isDesktop,
  hasQuickFacts,
}: {
  placement: AdPreviewPlacement;
  isDesktop: boolean;
  hasQuickFacts: boolean;
}): boolean {
  if (placement === 'bottom') {
    return true;
  }
  if (placement === 'sidebar') {
    return isDesktop && hasQuickFacts;
  }
  return !isDesktop || !hasQuickFacts;
}

export function planHomeFeedAdPreview(
  itemCount: number,
  pageType: HomeFeedColumnType,
): {
  communityIndex: number | null;
  adIndices: Set<number>;
  affiliateIndices: Set<number>;
} {
  const adIndices = new Set<number>();
  const affiliateIndices = new Set<number>();
  // Sits before the first ad slot so the two never share a position.
  const communityIndex = pageType === 'admit-card' && itemCount > 2 ? 2 : null;

  // All Hodivo Direct and uncapped: AdSense is not approved yet, and slots
  // are fixed multiples so loading more rows never moves an earlier one.
  for (
    let idx = HOME_FEED_AD_EVERY - 1;
    idx < itemCount;
    idx += HOME_FEED_AD_EVERY
  ) {
    adIndices.add(idx);
  }

  if (itemCount < 6) {
    return { communityIndex, adIndices, affiliateIndices };
  }

  const firstAffiliate = pageType === 'result' ? 3 : 8;
  for (let idx = firstAffiliate; idx < itemCount; idx += idx === 3 ? 11 : 12) {
    let freeIndex = idx;
    while (adIndices.has(freeIndex) || freeIndex === communityIndex) {
      freeIndex += 1;
    }
    if (freeIndex < itemCount) affiliateIndices.add(freeIndex);
  }

  return { communityIndex, adIndices, affiliateIndices };
}

export function planExamUpdatesAdPreview(itemCount: number): {
  adIndices: Set<number>;
  houseAdIndices: Set<number>;
  showPreFooter: boolean;
} {
  const adIndices = new Set<number>();
  const houseAdIndices = new Set<number>();
  if (itemCount < 6) {
    return { adIndices, houseAdIndices, showPreFooter: false };
  }
  let lastAdIdx = -1;
  for (
    let idx = 3;
    idx < itemCount && adIndices.size < MAX_EXAM_UPDATES_ADS;
    idx += adIndices.size % 2 ? 5 : 4
  ) {
    if (adIndices.size % 2 === 1) houseAdIndices.add(idx);
    adIndices.add(idx);
    lastAdIdx = idx;
  }
  const showPreFooter = lastAdIdx === -1 || itemCount - 1 - lastAdIdx >= 4;
  return { adIndices, houseAdIndices, showPreFooter };
}

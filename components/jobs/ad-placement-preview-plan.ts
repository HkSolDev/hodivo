export type AdPreviewPlacement = 'sidebar' | 'inline' | 'bottom';
export type HomeFeedColumnType = 'job' | 'result' | 'admit-card';

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_HOME_FEED_ADS_PER_COLUMN = 3;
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
  googleAdIndices: Set<number>;
  affiliateIndices: Set<number>;
} {
  const adIndices = new Set<number>();
  const googleAdIndices = new Set<number>();
  const affiliateIndices = new Set<number>();
  const communityIndex = pageType === 'admit-card' && itemCount > 3 ? 3 : null;

  if (itemCount < 6) {
    return { communityIndex, adIndices, googleAdIndices, affiliateIndices };
  }

  const firstAd = pageType === 'job' ? 3 : 2;
  const firstAffiliate = pageType === 'result' ? 3 : 8;

  for (
    let idx = firstAd;
    idx < itemCount && adIndices.size < MAX_HOME_FEED_ADS_PER_COLUMN;
    idx += 5
  ) {
    // Use the slot order so loading more rows preserves earlier assignments.
    if (adIndices.size % 2 === (pageType === 'result' ? 1 : 0)) {
      googleAdIndices.add(idx);
    }
    adIndices.add(idx);
  }

  for (let idx = firstAffiliate; idx < itemCount; idx += idx === 3 ? 11 : 12) {
    let freeIndex = idx;
    while (adIndices.has(freeIndex) || freeIndex === communityIndex) {
      freeIndex += 1;
    }
    if (freeIndex < itemCount) affiliateIndices.add(freeIndex);
  }

  return { communityIndex, adIndices, googleAdIndices, affiliateIndices };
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

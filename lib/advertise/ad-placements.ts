import type { AdSizeId } from './ad-sizes.js';

export const HODIVO_DIRECT_PLACEMENTS = [
  'sidebar',
  'inline',
  'home-job',
  'home-result',
  'home-admit-card',
  'exam-updates-feed',
  'paper-hub-feed',
  'bottom',
  'home-bottom',
  'open-jobs-feed',
  'closed-jobs-feed',
  'corporate-jobs-feed',
  'exam-update-detail-promo',
  'paper-catalogue',
  'paper-catalogue-promo',
  'paper-hub-promo',
  'paper-detail-promo',
  'mock-test-promo',
  'prepare-file-bottom',
] as const;

export type HodivoDirectPlacement = (typeof HODIVO_DIRECT_PLACEMENTS)[number];

const HODIVO_DIRECT_PLACEMENT_SET = new Set<string>(HODIVO_DIRECT_PLACEMENTS);

const WIDE_DIRECT_PLACEMENTS = new Set<string>([
  'bottom',
  'home-bottom',
  'open-jobs-feed',
  'closed-jobs-feed',
  'corporate-jobs-feed',
  'exam-update-detail-promo',
  'paper-catalogue',
  'paper-catalogue-promo',
  'paper-hub-promo',
  'paper-detail-promo',
  'mock-test-promo',
  'prepare-file-bottom',
]);

/** Type guard for known Hodivo Direct ad placements. */
export function isHodivoDirectPlacement(
  value: string,
): value is HodivoDirectPlacement {
  return HODIVO_DIRECT_PLACEMENT_SET.has(value);
}

/** Maps a Hodivo Direct placement name to its creative size variant. */
export function hodivoDirectSize(placement: string): AdSizeId {
  if (placement === 'sidebar') return 'tall';
  if (WIDE_DIRECT_PLACEMENTS.has(placement)) return 'wide';
  return 'compact';
}

export type AffiliateProviderKey =
  | 'amazon'
  | 'examatlas'
  | 'testseriespro'
  | 'testbook'
  | 'bookchor'
  | 'inrdeals'
  | 'pw';

/**
 * Canonical provider priority order across feeds and detail cards:
 * ExamAtlas (5) > Test Series Pro (4) > Amazon (3) > Testbook / PW (2) > Bookchor / INRDeals (1).
 */
export const AFFILIATE_PROVIDER_PRIORITY: Readonly<
  Record<AffiliateProviderKey, number>
> = {
  examatlas: 5,
  testseriespro: 4,
  amazon: 3,
  testbook: 2,
  pw: 2,
  bookchor: 1,
  inrdeals: 1,
};

export function affiliateProviderPriority(
  provider: string | null | undefined,
): number {
  if (!provider) return 0;
  return AFFILIATE_PROVIDER_PRIORITY[provider as AffiliateProviderKey] ?? 0;
}

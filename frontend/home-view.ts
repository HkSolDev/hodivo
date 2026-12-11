import type { JobFilters } from './public-job-filters.js';
import { affiliateProviderPriority } from './affiliate-provider-priority.js';

export const HOME_PREVIEW_LIMIT = 10;
export const HOME_INSERT_SPACING = 7;

const COMMUNITY_SLOT_OFFSETS = [2, 3, 4] as const;

export function homeCommunityPromptIndex(
  itemCount: number,
  seed = 0,
): number | null {
  const index =
    COMMUNITY_SLOT_OFFSETS[
      ((seed % COMMUNITY_SLOT_OFFSETS.length) + COMMUNITY_SLOT_OFFSETS.length) %
        COMMUNITY_SLOT_OFFSETS.length
    ];
  return itemCount > index ? index : null;
}

export function homeStudyResourceSlots<
  Resource extends { primary: { id: string; providerKey?: string } },
>(
  items: readonly { id: string; studyResource?: Resource | null }[],
  trending: readonly Resource[] = [],
  {
    reserveFirstSlot = false,
    excludeIds = [],
  }: { reserveFirstSlot?: boolean; excludeIds?: Iterable<string> } = {},
) {
  const spacing = HOME_INSERT_SPACING;
  const slots = new Map<number, Resource>();
  const used = new Set<string>(excludeIds);
  for (
    let end = reserveFirstSlot ? 2 * spacing : spacing;
    end <= items.length;
    end += spacing
  ) {
    const candidates = items
      .slice(end - spacing, end)
      .flatMap(({ studyResource }) =>
        studyResource && !used.has(studyResource.primary.id)
          ? [studyResource]
          : [],
      )
      .sort(
        (a, b) =>
          affiliateProviderPriority(b.primary.providerKey) -
          affiliateProviderPriority(a.primary.providerKey),
      );
    const pool = candidates.length ? candidates : trending;
    if (!pool.length) continue;
    const unused = pool.filter((offer) => !used.has(offer.primary.id));
    const recommendation = (unused.length ? unused : pool)[0];
    slots.set(end - 1, recommendation);
    used.add(recommendation.primary.id);
  }
  return slots;
}

export interface HomeView {
  layout: 'rows' | 'cards';
  recLayout: 'rows' | 'cards';
  recSort: 'soonest' | 'furthest';
  reviewProfile?: 'guest' | 'setup' | 'ready';
}

export function readHomeView(
  params: URLSearchParams,
  allowReview = false,
): HomeView | null {
  const layout = params.get('layout') ?? 'rows';
  const recLayout = params.get('recLayout') ?? 'cards';
  const recSort = params.get('recSort') ?? 'soonest';
  const reviewProfile = allowReview
    ? (params.get('reviewProfile') ?? 'ready')
    : undefined;
  if (
    ['layout', 'recLayout', 'recSort', 'reviewProfile'].some(
      (key) => params.getAll(key).length > 1,
    ) ||
    !['rows', 'cards'].includes(layout) ||
    !['rows', 'cards'].includes(recLayout) ||
    !['soonest', 'furthest'].includes(recSort) ||
    (reviewProfile !== undefined &&
      !['guest', 'setup', 'ready'].includes(reviewProfile))
  )
    return null;
  return {
    layout: layout as HomeView['layout'],
    recLayout: recLayout as HomeView['recLayout'],
    recSort: recSort as HomeView['recSort'],
    ...(reviewProfile
      ? { reviewProfile: reviewProfile as HomeView['reviewProfile'] }
      : {}),
  };
}

export function homeSearchParams(
  filters: JobFilters,
  page: number,
  view: HomeView,
) {
  const params = new URLSearchParams({ sort: filters.sort });
  if (filters.q) params.set('q', filters.q);
  if (filters.qualification) params.set('qualification', filters.qualification);
  if (filters.state) params.set('state', filters.state);
  if (page > 1) params.set('page', String(page));
  params.set('layout', view.layout);
  params.set('recLayout', view.recLayout);
  params.set('recSort', view.recSort);
  if (view.reviewProfile) params.set('reviewProfile', view.reviewProfile);
  return params;
}

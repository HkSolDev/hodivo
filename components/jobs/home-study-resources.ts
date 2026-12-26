import {
  loadStoredAffiliateOffers,
  resolveAffiliateConfig,
  resolveAffiliateRecommendation,
  type AffiliateMatchContext,
} from '@/src/lib/affiliate-recommendations';
import { affiliateProviderPriority } from '@/frontend/affiliate-provider-priority';
import type { ExamUpdateSummary } from '../exam-updates/exam-updates-data';
import {
  isFinalSelectionStage,
  normalizeStageToken,
  resolveVerifiedExamKey,
} from '../exam-updates/exam-updates-next-links';
import type { PublicJobItem } from './job-card';
import { getJobsBackendUrl } from './jobs-server-cache';
import { HOME_PREVIEW_LIMIT } from '@/frontend/home-view';
import type { AffiliateRecommendationItem } from '../papers/papers-data';

function withStudyResources<Item extends { id: string }>(
  items: Item[],
  getContext: (item: Item) => AffiliateMatchContext | null,
  allowSearch: boolean,
): Array<Item & { studyResource?: AffiliateRecommendationItem }> {
  const config = resolveAffiliateConfig();
  if (!config.enabled) return items;
  const catalog = loadStoredAffiliateOffers();
  return items.map((item) => {
    const context = getContext(item);
    if (!context?.examKey) return item;
    const recommendation = resolveAffiliateRecommendation(
      context,
      catalog,
      config,
      item.id,
    );
    if (
      !recommendation ||
      (!allowSearch && recommendation.primary.isSearchFallback)
    )
      return item;
    return { ...item, studyResource: recommendation };
  });
}

export function withJobStudyResources(jobs: PublicJobItem[]) {
  const sanitized = jobs.map((job) => {
    const copy = { ...job } as Record<string, unknown>;
    delete copy.source;
    delete copy.sourceName;
    return copy as unknown as PublicJobItem;
  });
  return withStudyResources(
    sanitized,
    (job) =>
      typeof job.examKey === 'string'
        ? { examKey: job.examKey.trim(), postName: job.postName }
        : null,
    true,
  );
}

export function withExamUpdateStudyResources(updates: ExamUpdateSummary[]) {
  return withStudyResources(
    updates,
    (update) => {
      if (typeof update.recruitment.identityKey !== 'string') return null;
      const examKey = resolveVerifiedExamKey(update);
      const stage = typeof update.stage === 'string' ? update.stage : null;
      const isResult = update.kind === 'RESULT';
      if (isResult && isFinalSelectionStage(stage)) return null;
      const targetStage = isResult ? update.nextStage : stage;
      const stageOrPaper =
        typeof targetStage === 'string'
          ? normalizeStageToken(targetStage)?.replaceAll('-', ' ')
          : null;
      return stageOrPaper
        ? { examKey, stageOrPaper, requireExactStage: isResult }
        : null;
    },
    false,
  );
}

const TRENDING_EXAMS = [
  [/^upsc nda\b/i, 'upsc-nda', 'UPSC NDA'],
  [/^upsc (?:combined defence services|cds)\b/i, 'upsc-cds', 'UPSC CDS'],
  [/^up police sub inspector\b/i, 'up-police-si', 'UP Police Sub Inspector'],
] as const;

type TrendingStudyJob = Pick<
  PublicJobItem,
  'id' | 'postName' | 'examKey' | 'popularityRank' | 'visitorCount'
>;

export async function fetchTrendingStudyJobs(): Promise<TrendingStudyJob[]> {
  if (!resolveAffiliateConfig().enabled) return [];
  try {
    const response = await fetch(
      `${getJobsBackendUrl()}/api/jobs?sort=popular&pageSize=${HOME_PREVIEW_LIMIT}`,
      { next: { revalidate: 60 }, signal: AbortSignal.timeout(1500) },
    );
    if (!response.ok) return [];
    const body: { data?: unknown } | null = await response.json();
    if (!Array.isArray(body?.data)) return [];
    return body.data.filter(
      (job: Partial<TrendingStudyJob> | null): job is TrendingStudyJob =>
        typeof job?.id === 'string' && typeof job?.postName === 'string',
    );
  } catch {
    return [];
  }
}

export function homeTrendingStudyResources(
  jobs: TrendingStudyJob[],
  updates: ExamUpdateSummary[],
): AffiliateRecommendationItem[] {
  const ranked = [...jobs].sort(
    (a, b) =>
      (a.popularityRank ?? Infinity) - (b.popularityRank ?? Infinity) ||
      (b.visitorCount ?? 0) - (a.visitorCount ?? 0),
  );
  const rankedResources = withStudyResources(
    ranked,
    (job) => {
      if (typeof job.examKey === 'string' && job.examKey.trim()) {
        return { examKey: job.examKey.trim(), postName: job.postName };
      }
      const match = TRENDING_EXAMS.find(([pattern]) =>
        pattern.test(job.postName),
      );
      return match ? { examKey: match[1], examName: match[2] } : null;
    },
    true,
  );
  const collect = (
    items: { studyResource?: AffiliateRecommendationItem }[],
    limit: number,
  ) => {
    const offers = new Map<string, AffiliateRecommendationItem>();
    for (const { studyResource } of items) {
      if (!studyResource || offers.has(studyResource.primary.id)) continue;
      offers.set(studyResource.primary.id, studyResource);
      if (offers.size >= limit) break;
    }
    return [...offers.values()];
  };
  const pool: AffiliateRecommendationItem[] = [
    ...collect(rankedResources, 6),
    ...collect(withExamUpdateStudyResources(updates), 2),
  ];

  // Include active Bookchor store campaign in the ranked homepage pool (rank 5)
  const config = resolveAffiliateConfig();
  if (config.enabled && !config.disabledProviders.has('bookchor')) {
    const catalog = loadStoredAffiliateOffers();
    const bookchorOffer = catalog.offers.find(
      (o) =>
        o.active &&
        o.provider === 'bookchor' &&
        typeof o.trackedUrl === 'string' &&
        o.trackedUrl.trim().length > 0,
    );
    if (bookchorOffer?.trackedUrl) {
      pool.push({
        mode: 'CURATED',
        primary: {
          id: bookchorOffer.id,
          provider: 'Bookchor',
          providerKey: 'bookchor',
          resourceType: bookchorOffer.resourceType ?? 'BOOK',
          title: bookchorOffer.offerTitle,
          url: bookchorOffer.trackedUrl,
          ctaLabel: bookchorOffer.ctaLabel ?? 'Browse competitive books',
          isSearchFallback: false,
        },
        contextualSearch: null,
      });
    }
  }

  return pool.sort(
    (a, b) =>
      affiliateProviderPriority(b.primary.providerKey) -
      affiliateProviderPriority(a.primary.providerKey),
  );
}

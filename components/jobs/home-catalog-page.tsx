import { Suspense } from 'react';
import Link from 'next/link';
import { JobsBackToTop } from '@/components/jobs/jobs-back-to-top';
import {
  CatalogueGrid,
  fetchPublicJobs,
  type JobsApiResponse,
} from '@/components/jobs/catalogue-grid';
import { readJobFilters } from '@/frontend/public-job-filters';
import { JobSearchRegion } from '@/components/jobs/job-search-controls';
import {
  HOME_PREVIEW_LIMIT,
  homeStudyResourceSlots,
  readHomeView,
} from '@/frontend/home-view';
import { HubDirectory } from './hub-directory';
import { HomeReviewControls } from '@/components/jobs/home-layout-controls';
import { HomeReviewState } from '@/components/jobs/home-review-state';
import { HomeRecommendations } from '@/components/jobs/home-recommendations';
import { HomeBottomAd } from '@/components/jobs/ad-placement-preview';
import type { SearchOutcome } from '@/frontend/search-pending';
import { fetchExamUpdates } from '@/components/exam-updates/exam-updates-data';
import {
  EXAM_UPDATE_TABS,
  ExamUpdatesPreview,
} from '@/components/exam-updates/exam-updates-list';
import styles from './home-overview.module.css';
import { JumpNav } from '../ui/jump-nav';
import {
  homeTrendingStudyResources,
  withExamUpdateStudyResources,
  withJobStudyResources,
} from './home-study-resources';

function searchOutcome(result: JobsApiResponse | null): SearchOutcome {
  if (!result || !result.data) return 'unavailable';
  if (result.freshnessUnconfirmed) return 'stale';
  return 'results';
}

const HOME_SECTIONS = [
  { id: 'jobs', label: 'Jobs' },
  { id: 'results', label: 'Results' },
  { id: 'admit-cards', label: 'Admit Cards' },
] as const;

export async function HomeCatalogPage({
  searchParams,
  basePath = '/',
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
  basePath?: '/' | '/jobs';
}) {
  const resolvedSearchParams = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(resolvedSearchParams ?? {})) {
    for (const entry of Array.isArray(value)
      ? value
      : value === undefined
        ? []
        : [value])
      params.append(key, entry);
  }
  const filters = readJobFilters(params);
  const localReview =
    process.env.APTUS_LOCAL_REVIEW === '1' &&
    process.env.NODE_ENV === 'development';
  const view = readHomeView(params, localReview);
  const rawPage = params.get('page') ?? '1';
  const page = Number(rawPage);
  if (
    !filters ||
    !view ||
    params.getAll('page').length > 1 ||
    !/^[1-9]\d*$/.test(rawPage) ||
    !Number.isSafeInteger(page) ||
    page > 10000
  ) {
    return (
      <div className="notice notice-error">
        <h1>Check your search</h1>
        <p>
          Choose a supported qualification and sort order, and keep your search
          under 100 characters.
        </p>
        <Link href={basePath}>Reset search</Link>
      </div>
    );
  }

  const searching = Boolean(
    filters.q || filters.qualification || filters.state,
  );
  const showOverview =
    basePath === '/' &&
    !params.has('page') &&
    !searching &&
    (!filters.status || filters.status === 'open') &&
    !localReview;
  const [result, updates] = await Promise.all([
    fetchPublicJobs(page, filters),
    showOverview
      ? Promise.all(
          EXAM_UPDATE_TABS.map((tab) =>
            fetchExamUpdates({
              kind: tab.kind,
              limit: HOME_PREVIEW_LIMIT,
              signal: AbortSignal.timeout(1500),
            }),
          ),
        )
      : null,
  ]);
  const trendingResources = !localReview
    ? homeTrendingStudyResources(
        Array.isArray(result?.data) ? result.data : [],
        updates ? updates.flatMap((page) => page?.items ?? []) : [],
      )
    : [];
  const examUpdateColumnExcludes: string[][] = [];
  if (updates && !localReview) {
    const usedIds = new Set<string>();
    const jobPreviewItems = Array.isArray(result?.data)
      ? withJobStudyResources(result.data.slice(0, HOME_PREVIEW_LIMIT))
      : [];
    for (const offer of homeStudyResourceSlots(
      jobPreviewItems,
      trendingResources,
    ).values()) {
      usedIds.add(offer.primary.id);
    }
    for (const page of updates) {
      examUpdateColumnExcludes.push([...usedIds]);
      const enriched = withExamUpdateStudyResources(page?.items ?? []);
      for (const offer of homeStudyResourceSlots(enriched, trendingResources, {
        excludeIds: usedIds,
      }).values()) {
        usedIds.add(offer.primary.id);
      }
    }
  }
  const review = localReview && result?.designReview === true;
  if (!review) delete view.reviewProfile;
  const ready = view.reviewProfile === 'ready';
  const catalogue = (
    <CatalogueGrid
      page={page}
      filters={filters}
      view={view}
      result={result}
      basePath={basePath}
      previewLimit={updates ? HOME_PREVIEW_LIMIT : undefined}
      trendingResources={trendingResources}
    />
  );

  const content = (
    <div className={updates ? `home-page ${styles.overview}` : 'home-page'}>
      <h1 id="page-title" className="sr-only" tabIndex={-1}>
        {basePath === '/jobs' ? 'Open Government Jobs' : 'All jobs'}
      </h1>

      {updates ? (
        <>
          {/* The buttons stay pinned only while their sections are in view. */}
          <div>
            <JumpNav sections={HOME_SECTIONS} className={styles.jumpNav!} />
            <div className={styles.columns}>
              {catalogue}
              {EXAM_UPDATE_TABS.map((tab, index) => (
                <ExamUpdatesPreview
                  key={tab.value}
                  tab={tab}
                  items={updates[index]?.items}
                  nextCursor={updates[index]?.nextCursor}
                  trendingResources={trendingResources}
                  excludeResourceIds={examUpdateColumnExcludes[index]}
                />
              ))}
            </div>
          </div>
          <HomeBottomAd />
        </>
      ) : (
        <JobSearchRegion
          basePath={basePath}
          filters={filters}
          view={view}
          page={page}
          outcome={searchOutcome(result)}
          results={catalogue}
        >
          {view.reviewProfile === 'setup' && !searching && (
            <section className="panel home-profile-gate">
              <h2>Find jobs for your qualifications</h2>
              <p>Complete your profile to see recommendations here.</p>
              <Link className="button button-secondary" href="/profile">
                Complete profile
              </Link>
            </section>
          )}
          {ready && result?.reviewRecommendations && (
            <HomeRecommendations
              jobs={result.reviewRecommendations}
              filters={filters}
              view={view}
            />
          )}
        </JobSearchRegion>
      )}
      {basePath === '/jobs' && (
        // Counting hubs must not hold back the job list.
        <Suspense>
          <HubDirectory />
        </Suspense>
      )}
      <JobsBackToTop headingId="page-title" />
      {view.reviewProfile === 'guest' && (
        <div className="home-guest-note">
          <strong>Want suggestions based on your profile?</strong>{' '}
          <Link href="/sign-in">Sign in to get started</Link>
        </div>
      )}
    </div>
  );
  return review ? (
    <HomeReviewState key={view.reviewProfile} profile={view.reviewProfile}>
      <HomeReviewControls view={view} />
      {content}
    </HomeReviewState>
  ) : (
    content
  );
}

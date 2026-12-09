import Link from 'next/link';
import { JobsBackToTop } from '@/components/jobs/jobs-back-to-top';
import {
  CatalogueGrid,
  fetchPublicJobs,
  type JobsApiResponse,
} from '@/components/jobs/catalogue-grid';
import { readJobFilters } from '@/frontend/public-job-filters';
import { JobSearchRegion } from '@/components/jobs/job-search-controls';
import { readHomeView } from '@/frontend/home-view';
import { HomeReviewControls } from '@/components/jobs/home-layout-controls';
import { HomeReviewState } from '@/components/jobs/home-review-state';
import { HomeRecommendations } from '@/components/jobs/home-recommendations';
import type { SearchOutcome } from '@/frontend/search-pending';

function searchOutcome(result: JobsApiResponse | null): SearchOutcome {
  if (!result || !result.data) return 'unavailable';
  if (result.freshnessUnconfirmed) return 'stale';
  return 'results';
}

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

  const result = await fetchPublicJobs(page, filters);
  const review = localReview && result?.designReview === true;
  if (!review) delete view.reviewProfile;
  const ready = view.reviewProfile === 'ready';
  const searching = Boolean(
    filters.q || filters.qualification || filters.state,
  );

  const content = (
    <div className="home-page">
      <h1 id="page-title" className="sr-only" tabIndex={-1}>
        {basePath === '/jobs' ? 'Open Government Jobs' : 'All jobs'}
      </h1>

      <JobSearchRegion
        filters={filters}
        view={view}
        page={page}
        outcome={searchOutcome(result)}
        results={
          <CatalogueGrid
            page={page}
            filters={filters}
            view={view}
            result={result}
            basePath={basePath}
          />
        }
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

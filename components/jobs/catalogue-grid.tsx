import Link from 'next/link';
import { JobCard, type PublicJobItem } from './job-card';
import { type JobFilters } from '@/frontend/public-job-filters';
import { fetchPublicJobsCached, getJobsBackendUrl } from './jobs-server-cache';
import { JobSortControl } from './job-search-controls';
import {
  HomeLayoutControls,
  HomeLayoutList,
  HomePaginationLink,
} from './home-layout-controls';
import { homeSearchParams, type HomeView } from '@/frontend/home-view';
import type { ReviewRecommendation } from './home-recommendations';
import { HomeSaveAction } from './home-review-state';
import styles from './catalogue-grid.module.css';

export interface JobsApiResponse {
  designReview?: boolean;
  reviewRecommendations?: ReviewRecommendation[];
  // True only when upstream failed and the last successful result is shown.
  freshnessUnconfirmed?: boolean;
  data: PublicJobItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

export { invalidateJobsCache, JOBS_CACHE_TAG } from './jobs-server-cache';

export async function fetchPublicJobs(
  page: number,
  filters: JobFilters,
): Promise<JobsApiResponse | null> {
  // Send single-state selections through `q` when no keyword is typed so
  // upstream backends without `?state=` still return state-filtered jobs.
  const upstreamFilters: JobFilters =
    filters.state && !filters.q
      ? { ...filters, q: filters.state, state: '' }
      : filters;
  const result = await fetchPublicJobsCached<JobsApiResponse>(
    page,
    upstreamFilters,
  );
  if (
    !Array.isArray(result?.data) ||
    !result.data.length ||
    result.designReview
  )
    return result;

  const params = new URLSearchParams();
  for (const { id } of result.data) params.append('id', id);
  try {
    const response = await fetch(
      `${getJobsBackendUrl()}/api/jobs/visitors/counts?${params}`,
      {
        cache: 'no-store',
        signal: AbortSignal.timeout(1000),
      },
    );
    if (!response.ok) return result;
    const { counts } = (await response.json()) as {
      counts: Record<string, number | null>;
    };
    return {
      ...result,
      data: result.data.map((job) => ({
        ...job,
        recentVisitorCount: Object.hasOwn(counts, job.id)
          ? counts[job.id]
          : null,
      })),
    };
  } catch {
    return result;
  }
}

export function CatalogueGrid({
  page,
  filters,
  view,
  result,
}: {
  page: number;
  filters: JobFilters;
  view: HomeView;
  result: JobsApiResponse | null;
}) {
  const hasFilters = Boolean(
    filters.q || filters.qualification || filters.state,
  );
  const firstPage = `/?${homeSearchParams(filters, 1, view)}#jobs`;

  return (
    <section
      id="jobs"
      className={`${styles.catalogue}${view.reviewProfile === 'ready' && !hasFilters ? ' home-all-after-recommendations' : ''}`}
      aria-labelledby="jobs-title"
    >
      <div className={`results-heading ${styles.header}`}>
        <div>
          <h2 id="jobs-title">
            {filters.state && !filters.q && !filters.qualification
              ? `${filters.state} jobs`
              : hasFilters
                ? 'Search results'
                : 'All jobs'}
          </h2>
          {result && (
            <p className={`muted ${styles.count}`}>
              {result.pagination.totalItems}{' '}
              {result.designReview ? 'example jobs' : 'jobs'}
            </p>
          )}
        </div>
        <div className="home-result-controls">
          <JobSortControl filters={filters} view={view} />
          <HomeLayoutControls filters={filters} view={view} page={page} />
        </div>
      </div>
      {result?.freshnessUnconfirmed && (
        <div className="notice" role="status">
          <p>
            Showing the last confirmed results. Freshness could not be confirmed
            just now; please try again shortly.
          </p>
        </div>
      )}
      {!result || !result.data ? (
        <div className="notice notice-error">
          <p>Jobs are temporarily unavailable. Please try again shortly.</p>
          <a href={`/?${homeSearchParams(filters, page, view)}#jobs`}>
            Try again
          </a>
        </div>
      ) : result.data.length === 0 ? (
        <div className="panel">
          <h3>
            {result.pagination.totalItems
              ? 'No jobs on this page'
              : hasFilters
                ? 'No jobs match your search'
                : 'No jobs available yet'}
          </h3>
          <p className="muted">
            {result.pagination.totalItems ? (
              <Link href={firstPage}>Return to the first page.</Link>
            ) : hasFilters ? (
              <Link
                href={`/?${homeSearchParams({ ...filters, q: '', qualification: '', state: '' }, 1, view)}`}
              >
                Clear search and filter
              </Link>
            ) : (
              'New notifications will appear here after the next successful collection.'
            )}
          </p>
        </div>
      ) : (
        <>
          <HomeLayoutList
            view={view}
            className={`${styles.grid} home-job-list`}
          >
            {result.data.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                actions={
                  view.reviewProfile ? (
                    <HomeSaveAction id={job.id} />
                  ) : undefined
                }
              />
            ))}
          </HomeLayoutList>
          {result.pagination.totalPages > 1 && (
            <nav className={styles.pagination} aria-label="Job pages">
              {result.pagination.page > 1 && (
                <HomePaginationLink
                  filters={filters}
                  page={result.pagination.page - 1}
                  view={view}
                  rel="prev"
                >
                  ← Previous page
                </HomePaginationLink>
              )}
              <span className="small">
                Page {result.pagination.page} of {result.pagination.totalPages}
              </span>
              {result.pagination.page < result.pagination.totalPages && (
                <HomePaginationLink
                  filters={filters}
                  page={result.pagination.page + 1}
                  view={view}
                  rel="next"
                >
                  Next page →
                </HomePaginationLink>
              )}
            </nav>
          )}
        </>
      )}
    </section>
  );
}

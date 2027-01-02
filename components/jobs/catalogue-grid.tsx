import { Fragment } from 'react';
import Link from 'next/link';
import { JobCard, type PublicJobItem } from './job-card';
import { PageNumbers } from './page-numbers';
import {
  jobSearchParams,
  readJobFilters,
  type JobFilters,
} from '@/frontend/public-job-filters';
import { JobsArchiveLoadMore } from './jobs-archive-load-more';
import { fetchPublicJobsCached, getJobsBackendUrl } from './jobs-server-cache';
import { JobSortControl } from './job-search-controls';
import {
  HomeLayoutControls,
  HomeLayoutList,
  HomePaginationLink,
} from './home-layout-controls';
import {
  homeSearchParams,
  homeStudyResourceSlots,
  type HomeView,
} from '@/frontend/home-view';
import type { ReviewRecommendation } from './home-recommendations';
import { HomeSaveAction } from './home-review-state';
import styles from './catalogue-grid.module.css';
import { JobOverviewFeed } from './home-overview-feed';
import { withJobStudyResources } from './home-study-resources';
import type { AffiliateRecommendationItem } from '../papers/papers-data';
import { AffiliateRecommendationCard } from '../recommendations/affiliate-recommendation-card';
import {
  DisplayAdPlacement,
  ExamUpdatesAdPreview,
} from './ad-placement-preview';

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
        // Aligned with the 30-minute Cloudflare job-visitor refresh cron.
        next: { revalidate: 1680 },
        signal: AbortSignal.timeout(1000),
      },
    );
    if (!response.ok) return result;
    const { counts, metric } = (await response.json()) as {
      metric?: string;
      counts: Record<string, number | null>;
    };
    return {
      ...result,
      data: result.data.map((job) => ({
        ...job,
        visitorMetric: metric === 'views' ? 'views' : undefined,
        visitorCount: Object.hasOwn(counts, job.id) ? counts[job.id] : null,
      })),
    };
  } catch {
    return result;
  }
}

async function loadHomeCataloguePage(query: string, page: number) {
  'use server';

  if (
    typeof query !== 'string' ||
    query.length > 1000 ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > 10000
  )
    return null;
  const filters = readJobFilters(new URLSearchParams(query));
  if (!filters) return null;
  const result = await fetchPublicJobs(page, filters);
  if (
    !result ||
    result.freshnessUnconfirmed ||
    !Array.isArray(result.data) ||
    !result.data.every((job) => typeof job?.id === 'string') ||
    result.pagination?.page !== page ||
    !Number.isSafeInteger(result.pagination.totalPages)
  )
    return null;
  return {
    items: withJobStudyResources(result.data),
    nextCursor:
      page < Math.min(10000, result.pagination.totalPages) ? page + 1 : null,
  };
}

export function CatalogueGrid({
  page,
  filters,
  view,
  result,
  basePath = '/',
  previewLimit,
  trendingResources,
}: {
  page: number;
  filters: JobFilters;
  view: HomeView;
  result: JobsApiResponse | null;
  basePath?: '/' | '/jobs';
  previewLimit?: number;
  trendingResources?: AffiliateRecommendationItem[];
}) {
  const hasFilters = Boolean(
    filters.q || filters.qualification || filters.state,
  );

  const query = jobSearchParams(filters).toString();
  const jobs = Array.isArray(result?.data) ? result.data : null;
  if (previewLimit) {
    const items = jobs?.slice(0, previewLimit) ?? [];
    const nextCursor =
      result &&
      !result.freshnessUnconfirmed &&
      result.pagination.totalPages > page
        ? page + 1
        : null;
    return (
      <section
        id="jobs"
        className={styles.catalogue}
        aria-labelledby="jobs-title"
      >
        <header>
          <h2 id="jobs-title">Jobs</h2>
          <Link
            href={filters.sort === 'newest' ? '/jobs' : `/jobs?${query}`}
            aria-label="All jobs"
            className="control-pill control-pill-tint"
          >
            All jobs <span aria-hidden="true">→</span>
          </Link>
        </header>
        {result?.freshnessUnconfirmed && (
          <p className="muted" role="status">
            Showing the last confirmed results.
          </p>
        )}
        {items.length ? (
          <JobOverviewFeed
            key={JSON.stringify([query, items.map(({ id }) => id), nextCursor])}
            items={withJobStudyResources(items)}
            nextCursor={nextCursor}
            loadPage={loadHomeCataloguePage.bind(null, query)}
            labelledBy="jobs-title"
            trendingResources={trendingResources}
          />
        ) : (
          <p className="muted">
            {jobs
              ? 'No jobs available yet.'
              : 'Jobs are temporarily unavailable.'}
          </p>
        )}
      </section>
    );
  }

  const enrichedJobs = jobs ? withJobStudyResources(jobs) : null;
  const studyResources = enrichedJobs
    ? homeStudyResourceSlots(enrichedJobs, trendingResources)
    : null;
  const cards = enrichedJobs?.map((job, index) => {
    const recommendation = studyResources?.get(index);
    return (
      <Fragment key={job.id}>
        <JobCard
          job={job}
          homeListing
          actions={
            view.reviewProfile ? (
              <HomeSaveAction id={job.id} iconOnly />
            ) : undefined
          }
        />
        {recommendation && (
          <div data-study-resource>
            <AffiliateRecommendationCard
              recommendation={recommendation}
              pagePath={basePath}
              pageType="job"
              feed
            />
          </div>
        )}
        {enrichedJobs.length >= 6 &&
          (index === 3 || index === 8) &&
          (basePath === '/jobs' ? (
            <DisplayAdPlacement
              placement="open-jobs-feed"
              slotId="2515384942"
              houseAd={index === 8}
            />
          ) : process.env.NODE_ENV !== 'production' ? (
            <div style={{ gridColumn: '1 / -1' }}>
              <ExamUpdatesAdPreview variant="bottom" />
            </div>
          ) : null)}
      </Fragment>
    );
  });
  const listClassName = `${styles.grid} home-job-list`;

  return (
    <section
      id="jobs"
      className={`${styles.catalogue}${view.reviewProfile === 'ready' && !hasFilters ? ' home-all-after-recommendations' : ''}`}
      aria-labelledby="jobs-title"
    >
      <div className={`results-heading ${styles.header}`}>
        <div className={styles.summary}>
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
          <a className={styles.skipJobs} href="#site-footer">
            Site links <span aria-hidden="true">↓</span>
          </a>
        </div>
        <div className="home-result-controls">
          <JobSortControl filters={filters} view={view} basePath={basePath} />
          <HomeLayoutControls
            filters={filters}
            view={view}
            page={page}
            basePath={basePath}
          />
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
          <a href={`${basePath}?${homeSearchParams(filters, page, view)}#jobs`}>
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
              <HomePaginationLink
                filters={filters}
                page={1}
                view={view}
                rel="prev"
                basePath={basePath}
              >
                Return to the first page.
              </HomePaginationLink>
            ) : hasFilters ? (
              <Link
                href={`${basePath}?${homeSearchParams({ ...filters, q: '', qualification: '', state: '' }, 1, view)}`}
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
          {page < Math.min(result.pagination.totalPages, 10000) &&
          !view.reviewProfile ? (
            <JobsArchiveLoadMore
              key={`${page}:${query}`}
              page={page}
              initialIds={result.data.map(({ id }) => id)}
              loadPage={loadHomeCataloguePage.bind(null, query)}
              view={view}
              className={listClassName}
              continuous={basePath !== '/jobs'}
              pagePath={basePath}
              trendingResources={trendingResources}
            >
              {cards}
            </JobsArchiveLoadMore>
          ) : (
            <HomeLayoutList view={view} className={listClassName}>
              {cards}
            </HomeLayoutList>
          )}
          {result.pagination.totalPages > 1 && (
            <details className={styles.browsePages} open={basePath === '/jobs'}>
              <summary>Browse by page</summary>
              <nav aria-label="Job pages">
                {result.pagination.page > 1 && (
                  <HomePaginationLink
                    filters={filters}
                    page={result.pagination.page - 1}
                    view={view}
                    rel="prev"
                    basePath={basePath}
                  >
                    ← Previous page
                  </HomePaginationLink>
                )}
                <PageNumbers
                  current={result.pagination.page}
                  total={Math.min(result.pagination.totalPages, 10000)}
                  renderLink={(target) => (
                    <HomePaginationLink
                      filters={filters}
                      page={target}
                      view={view}
                      basePath={basePath}
                    >
                      {target}
                    </HomePaginationLink>
                  )}
                />
                {result.pagination.page < result.pagination.totalPages && (
                  <HomePaginationLink
                    filters={filters}
                    page={result.pagination.page + 1}
                    view={view}
                    rel="next"
                    basePath={basePath}
                  >
                    Next page →
                  </HomePaginationLink>
                )}
              </nav>
            </details>
          )}
        </>
      )}
    </section>
  );
}

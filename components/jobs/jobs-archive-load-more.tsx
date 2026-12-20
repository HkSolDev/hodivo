'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { homeStudyResourceSlots, type HomeView } from '@/frontend/home-view';
import type { AffiliateRecommendationItem } from '../papers/papers-data';
import { AffiliateRecommendationCard } from '../recommendations/affiliate-recommendation-card';
import { ExamUpdatesAdPreview } from './ad-placement-preview';
import { HomeLayoutList } from './home-layout-controls';
import { JobCard, type PublicJobItem } from './job-card';
import styles from './catalogue-grid.module.css';

const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

type FeedJobItem = PublicJobItem & {
  studyResource?: AffiliateRecommendationItem;
};

export function JobsArchiveLoadMore({
  page,
  initialIds,
  loadPage,
  children,
  view,
  className,
  continuous = false,
  pagePath = '/jobs',
  trendingResources,
}: {
  page: number;
  initialIds: string[];
  loadPage: (
    page: number,
  ) => Promise<{ jobs: FeedJobItem[]; hasMore: boolean } | null>;
  children: ReactNode;
  view: HomeView;
  className: string;
  continuous?: boolean;
  pagePath?: '/' | '/jobs';
  trendingResources?: AffiliateRecommendationItem[];
}) {
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    clientSnapshot,
    serverSnapshot,
  );
  const trigger = useRef<HTMLDivElement>(null);
  const nextPage = useRef<number | null>(page + 1);
  const seen = useRef(new Set(initialIds));
  const inFlight = useRef(false);
  const attempted = useRef(false);
  const [jobs, setJobs] = useState<{ job: FeedJobItem; batchStart?: number }[]>(
    [],
  );
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error' | 'done'>(
    'idle',
  );
  const [announcement, setAnnouncement] = useState('');

  const loadMore = useCallback(async () => {
    const target = nextPage.current;
    if (inFlight.current || target === null) return;
    attempted.current = true;
    inFlight.current = true;
    setStatus('loading');
    setAnnouncement('Loading more jobs…');
    try {
      const result = await loadPage(target);
      if (!result) throw new Error('Job page unavailable');
      const added = result.jobs.filter(({ id }) => {
        if (seen.current.has(id)) return false;
        seen.current.add(id);
        return true;
      });
      nextPage.current = result.hasMore ? target + 1 : null;
      setJobs((current) => [
        ...current,
        ...added.map((job, index) => ({
          job,
          batchStart: continuous && index === 0 ? target : undefined,
        })),
      ]);
      setStatus(result.hasMore ? 'idle' : 'done');
      setAnnouncement(
        added.length === 1
          ? '1 more job loaded.'
          : `${added.length} more jobs loaded.`,
      );
    } catch {
      setStatus('error');
      setAnnouncement('More jobs could not be loaded. Please try again.');
    } finally {
      inFlight.current = false;
    }
  }, [continuous, loadPage]);

  useEffect(() => {
    if (!continuous) return;
    function pauseAtFooter() {
      if (window.location.hash === '#site-footer') setPaused(true);
    }
    pauseAtFooter();
    window.addEventListener('hashchange', pauseAtFooter);
    return () => window.removeEventListener('hashchange', pauseAtFooter);
  }, [continuous]);

  useEffect(() => {
    if (
      !trigger.current ||
      (continuous ? paused || status !== 'idle' : attempted.current) ||
      typeof IntersectionObserver === 'undefined'
    )
      return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      if (continuous && window.location.hash === '#site-footer') return;
      observer.disconnect();
      if (continuous || !attempted.current) void loadMore();
    });
    observer.observe(trigger.current);
    return () => observer.disconnect();
  }, [continuous, hydrated, loadMore, paused, status, jobs.length]);

  useEffect(() => {
    if (!continuous || !jobs.length) return;
    const markers = document.querySelectorAll<HTMLElement>(
      '#jobs [data-job-batch]',
    );
    function updatePage() {
      let visiblePage = page;
      for (const marker of markers) {
        if (marker.getBoundingClientRect().top > window.innerHeight / 2) break;
        visiblePage = Number(marker.dataset.jobBatch);
      }
      const url = new URL(window.location.href);
      if (Number(url.searchParams.get('page') ?? 1) === visiblePage) return;
      if (visiblePage === 1) url.searchParams.delete('page');
      else url.searchParams.set('page', String(visiblePage));
      window.history.replaceState(window.history.state, '', url);
    }
    window.addEventListener('scroll', updatePage, { passive: true });
    return () => window.removeEventListener('scroll', updatePage);
  }, [continuous, jobs, page]);

  const appendedResources = homeStudyResourceSlots(
    [
      ...initialIds.map((id) => ({ id })),
      ...jobs.map(({ job }) => ({
        id: job.id,
        studyResource: job.studyResource,
      })),
    ],
    trendingResources,
  );

  return (
    <>
      <HomeLayoutList view={view} className={className}>
        {children}
        {jobs.map(({ job, batchStart }, index) => {
          const globalIndex = initialIds.length + index;
          const recommendation = appendedResources.get(globalIndex);
          return (
            <Fragment key={job.id}>
              <JobCard job={job} batchStart={batchStart} homeListing />
              {recommendation && (
                <div data-study-resource>
                  <AffiliateRecommendationCard
                    recommendation={recommendation}
                    pagePath={pagePath}
                    pageType="job"
                    feed
                  />
                </div>
              )}
              {process.env.NODE_ENV !== 'production' &&
                (globalIndex === 15 || globalIndex === 21) && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <ExamUpdatesAdPreview variant="bottom" />
                  </div>
                )}
            </Fragment>
          );
        })}
      </HomeLayoutList>
      {hydrated && (
        <div
          ref={trigger}
          className={
            continuous ? styles.continuousStatus : styles.archiveLoadMore
          }
        >
          {(!continuous ||
            status === 'error' ||
            (paused && status === 'idle')) && (
            <button
              type="button"
              className="button button-secondary"
              aria-disabled={status === 'loading' || status === 'done'}
              onClick={loadMore}
            >
              {status === 'error'
                ? 'Retry loading more jobs'
                : status === 'done'
                  ? 'No more jobs'
                  : 'Load more'}
            </button>
          )}
          <div role="status" className="small muted">
            {continuous && status === 'done' ? 'End of results' : announcement}
          </div>
        </div>
      )}
    </>
  );
}

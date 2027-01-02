'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useFeedLoader, type LoadPage } from '../use-feed-loader';
import { homeStudyResourceSlots, type HomeView } from '@/frontend/home-view';
import type { AffiliateRecommendationItem } from '../papers/papers-data';
import { AffiliateRecommendationCard } from '../recommendations/affiliate-recommendation-card';
import { ExamUpdatesAdPreview } from './ad-placement-preview';
import { HomeLayoutList } from './home-layout-controls';
import { JobCard, type PublicJobItem } from './job-card';
import styles from './catalogue-grid.module.css';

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
  loadPage: LoadPage<FeedJobItem, number>;
  children: ReactNode;
  view: HomeView;
  className: string;
  continuous?: boolean;
  pagePath?: '/' | '/jobs';
  trendingResources?: AffiliateRecommendationItem[];
}) {
  const [paused, setPaused] = useState(false);
  const { batches, controls } = useFeedLoader({
    initialIds,
    initialCursor: page + 1,
    page,
    loadPage,
    autoLimit: continuous ? Infinity : 1,
    paused,
    className: continuous ? styles.continuousStatus : styles.archiveLoadMore,
  });
  const jobs = batches.flatMap(({ items, cursor }) =>
    items.map((job, index) => ({
      job,
      batchStart: continuous && index === 0 ? cursor : undefined,
    })),
  );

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
  }, [continuous, jobs.length, page]);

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
      {controls}
    </>
  );
}

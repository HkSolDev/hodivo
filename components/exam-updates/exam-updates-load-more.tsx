'use client';

import React, { type ReactNode } from 'react';
import { useFeedLoader, type LoadPage } from '../use-feed-loader';
import type { AffiliateRecommendationItem } from '../papers/papers-data';
import { ExamUpdateFeedRow } from './exam-update-card';
import {
  planExamUpdatesFeed,
  type ExamUpdatesTabValue,
  type ExamUpdateSummary,
} from './exam-updates-data';
import { ExamUpdatesPaginationNav } from './exam-updates-pagination-nav';
import styles from './exam-updates.module.css';

export type FeedExamUpdateItem = ExamUpdateSummary & {
  studyResource?: AffiliateRecommendationItem;
};

export interface ExamUpdatesLoadMoreInitialItem {
  id: string;
  studyResource?: AffiliateRecommendationItem;
}

export function ExamUpdatesLoadMore({
  tabValue,
  q,
  page,
  totalPages,
  initialNextCursor,
  initialItems,
  loadPage,
  listClassName,
  pageType,
  adSlotId,
  trendingResources,
  children,
}: {
  tabValue: ExamUpdatesTabValue;
  q: string;
  page: number;
  totalPages: number;
  initialNextCursor: string | null;
  initialItems: ExamUpdatesLoadMoreInitialItem[];
  loadPage: LoadPage<FeedExamUpdateItem, string>;
  listClassName: string;
  pageType: 'result' | 'admit-card';
  adSlotId: string;
  trendingResources?: AffiliateRecommendationItem[];
  children: ReactNode;
}) {
  const { batches, nextPage, controls } = useFeedLoader({
    initialIds: initialItems.map(({ id }) => id),
    initialCursor: initialNextCursor,
    page,
    loadPage,
    noun: 'update',
    stopOnEmpty: true,
    className: styles.loadMore,
    totalPages,
  });
  const items = batches.flatMap((batch) => batch.items);
  const allResourceItems = [
    ...initialItems,
    ...items.map(({ id, studyResource }) => ({ id, studyResource })),
  ];
  const { communityIndex, studyResources, adPlan } = planExamUpdatesFeed(
    allResourceItems,
    trendingResources,
    pageType,
  );

  return (
    <>
      <ul className={listClassName}>
        {children}
        {items.map((update, index) => {
          const globalIndex = initialItems.length + index;
          return (
            <ExamUpdateFeedRow
              key={update.id}
              update={update}
              pageType={pageType}
              adSlotId={adSlotId}
              showCommunityPrompt={
                communityIndex !== null &&
                initialItems.length <= communityIndex &&
                globalIndex === communityIndex
              }
              recommendation={studyResources.get(globalIndex)}
              showAd={adPlan.adIndices.has(globalIndex)}
              houseAd={adPlan.houseAdIndices.has(globalIndex)}
            />
          );
        })}
      </ul>
      {controls}
      <ExamUpdatesPaginationNav
        tabValue={tabValue}
        q={q}
        previousPage={page > 1 ? page - 1 : null}
        nextPage={nextPage}
      />
    </>
  );
}

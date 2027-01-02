'use client';

import { Fragment, useRef, type ReactNode } from 'react';
import { useFeedPages, type LoadPage } from '../use-feed-loader';
import { HodivoDirectAd } from '../ads/hodivo-direct-ad';
import { isAdSenseServingEnabled } from '../ads/adsense';
import { ExamUpdateCard } from '../exam-updates/exam-update-card';
import type { ExamUpdateSummary } from '../exam-updates/exam-updates-data';
import type { AffiliateRecommendationItem } from '../papers/papers-data';
import { AffiliateRecommendationCard } from '../recommendations/affiliate-recommendation-card';
import { CommunityPrompt } from '../community/community-prompt';
import {
  homeCommunityPromptIndex,
  homeStudyResourceSlots,
} from '@/frontend/home-view';
import {
  adNetworkMeta,
  hodivoDirectSize,
  planHomeFeedAdPreview,
  FeedPlacementPromo,
  useLocalAdPreview,
} from './ad-placement-preview';
import { HOME_FEED_AD_EVERY } from './ad-placement-preview-plan';
import { JobCard, type PublicJobItem } from './job-card';
import styles from './home-overview.module.css';

type FeedItem<Item> = Item & { studyResource?: AffiliateRecommendationItem };

type FeedProps<Item, Cursor extends number | string> = {
  items: FeedItem<Item>[];
  nextCursor: Cursor | null;
  loadPage: LoadPage<FeedItem<Item>, Cursor>;
  labelledBy: string;
  trendingResources?: AffiliateRecommendationItem[];
  excludeResourceIds?: readonly string[];
};

function OverviewFeed<
  Item extends { id: string },
  Cursor extends number | string,
>({
  items,
  nextCursor,
  loadPage,
  labelledBy,
  asList = false,
  renderItem,
  pageType,
  trendingResources,
  excludeResourceIds,
}: FeedProps<Item, Cursor> & {
  asList?: boolean;
  renderItem: (item: Item) => ReactNode;
  pageType: 'job' | 'result' | 'admit-card';
}) {
  const { hydrated, next, status, loadMore, batches } = useFeedPages({
    initialIds: items.map(({ id }) => id),
    initialCursor: nextCursor,
    loadPage,
  });
  const lastScrollTop = useRef(0);
  const Tag = asList ? 'ul' : 'div';
  const End = asList ? 'li' : 'div';
  const allItems = [...items, ...batches.flatMap((batch) => batch.items)];
  const localAdPreview = useLocalAdPreview();
  const showLiveAds =
    hydrated && isAdSenseServingEnabled(window.location.hostname);
  const columnIndex = pageType === 'job' ? 0 : pageType === 'result' ? 1 : 2;
  const defaultCommunityIndex = homeCommunityPromptIndex(
    allItems.length,
    columnIndex,
  );
  const defaultResources = homeStudyResourceSlots(allItems, trendingResources, {
    excludeIds: excludeResourceIds,
  });
  const previewPlan =
    localAdPreview || showLiveAds
      ? planHomeFeedAdPreview(allItems.length, pageType)
      : null;
  const communityIndex = previewPlan
    ? previewPlan.communityIndex
    : defaultCommunityIndex;
  const resources = (() => {
    if (!previewPlan) return defaultResources;
    const pool = [...defaultResources.values(), ...(trendingResources ?? [])];
    const mapped = new Map<number, AffiliateRecommendationItem>();
    let cursor = 0;
    for (const idx of previewPlan.affiliateIndices) {
      const offer = pool[cursor];
      if (!offer) break;
      mapped.set(idx, offer);
      cursor = (cursor + 1) % pool.length;
    }
    return mapped;
  })();

  return (
    <Tag
      className={styles.list}
      aria-labelledby={labelledBy}
      aria-busy={status === 'loading'}
      role={asList ? undefined : 'group'}
      tabIndex={0}
      data-overview-feed
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        const movingDown = scrollTop > lastScrollTop.current;
        lastScrollTop.current = scrollTop;
        if (
          movingDown &&
          status === 'idle' &&
          scrollHeight - scrollTop - clientHeight < 64
        ) {
          void loadMore();
        }
      }}
    >
      {allItems.map((item, index) => {
        const recommendation = resources.get(index);
        const showAd = previewPlan?.adIndices.has(index) ?? false;
        const { network, label } = adNetworkMeta(true);
        return (
          <Fragment key={item.id}>
            {renderItem(item)}
            {showAd && (
              <End
                className={styles.resourceRow}
                data-ad-preview={localAdPreview ? 'true' : undefined}
                data-ad-placement={`home-${pageType}`}
                data-ad-size={hodivoDirectSize(`home-${pageType}`)}
              >
                <aside
                  className={styles.feedAdFrame}
                  aria-label={label}
                  data-ad-network={network}
                >
                  <p className={styles.feedAdLabel}>{label}</p>
                  <HodivoDirectAd
                    gridSlot={{
                      row: Math.floor(index / HOME_FEED_AD_EVERY),
                      column: columnIndex,
                    }}
                    placement={`home-${pageType}`}
                    size={hodivoDirectSize(`home-${pageType}`)}
                    fallback={<FeedPlacementPromo />}
                  />
                </aside>
              </End>
            )}
            {communityIndex !== null && index === communityIndex && (
              <End className={styles.resourceRow} data-community-card>
                <CommunityPrompt
                  placement={`home-${pageType}-feed`}
                  variant="feed"
                />
              </End>
            )}
            {recommendation && (
              <End className={styles.resourceRow} data-study-resource>
                <AffiliateRecommendationCard
                  recommendation={recommendation}
                  pagePath="/"
                  pageType={pageType}
                  feed
                />
              </End>
            )}
          </Fragment>
        );
      })}
      {hydrated && nextCursor !== null && (
        <End className={styles.feedEnd}>
          {next === null ? (
            <span className="small muted" role="status">
              End of list
            </span>
          ) : (
            <button
              type="button"
              className={styles.loadMoreButton}
              aria-label={status === 'error' ? undefined : 'Load more'}
              aria-disabled={status === 'loading'}
              onClick={loadMore}
            >
              {status !== 'error' && (
                <span className={styles.spinner} aria-hidden="true" />
              )}
              <span>
                {status === 'error'
                  ? 'Retry loading'
                  : 'Loading more notices...'}
              </span>
            </button>
          )}
        </End>
      )}
    </Tag>
  );
}

export function JobOverviewFeed(props: FeedProps<PublicJobItem, number>) {
  return (
    <OverviewFeed
      {...props}
      pageType="job"
      renderItem={(job) => <JobCard job={job} preview />}
    />
  );
}

export function ExamUpdateOverviewFeed(
  props: FeedProps<ExamUpdateSummary, string>,
) {
  return (
    <OverviewFeed
      {...props}
      asList
      pageType={props.items[0]?.kind === 'RESULT' ? 'result' : 'admit-card'}
      renderItem={(update) => (
        <ExamUpdateCard
          update={update}
          preview
          showKindBadge={update.kind === 'CITY_DETAILS'}
        />
      )}
    />
  );
}

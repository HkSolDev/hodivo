import React from 'react';
import Link from 'next/link';
import { HOME_PREVIEW_LIMIT } from '@/frontend/home-view';
import { feedPosition } from '../feed-pagination';
import { ExamUpdateOverviewFeed } from '../jobs/home-overview-feed';
import { withExamUpdateStudyResources } from '../jobs/home-study-resources';
import { SearchSubmitButton } from '../jobs/search-submit-button';
import type { AffiliateRecommendationItem } from '../papers/papers-data';
import { ExamUpdateFeedRow } from './exam-update-card';
import {
  EXAM_UPDATE_TABS,
  examUpdatesTabHref,
  fetchExamUpdates,
  MAX_EXAM_UPDATES_PAGE,
  planExamUpdatesFeed,
  type ExamUpdateListFilter,
  type ExamUpdatesTab,
  type ExamUpdateSummary,
} from './exam-updates-data';
import {
  ExamUpdatesLoadMore,
  type FeedExamUpdateItem,
} from './exam-updates-load-more';
import { ExamUpdatesPaginationNav } from './exam-updates-pagination-nav';
import styles from './exam-updates.module.css';

export { EXAM_UPDATE_TABS, examUpdatesTabHref, type ExamUpdatesTab };

export function readExamUpdatesTab(
  raw: string | string[] | undefined,
): ExamUpdatesTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (
    EXAM_UPDATE_TABS.find((tab) => tab.value === value) ?? EXAM_UPDATE_TABS[0]
  );
}

export function readExamUpdatesQuery(
  raw: string | string[] | undefined,
): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
}

export function parseExamUpdatesPage(
  raw: string | string[] | undefined,
): number | null {
  if (Array.isArray(raw)) return null;
  const pageText = raw ?? '1';
  if (!/^[1-9]\d*$/.test(pageText)) return null;
  const page = Number(pageText);
  return Number.isSafeInteger(page) && page <= MAX_EXAM_UPDATES_PAGE
    ? page
    : null;
}

async function loadMoreExamUpdates(
  kind: ExamUpdateListFilter,
  q: string,
  cursor: string,
): Promise<{
  items: FeedExamUpdateItem[];
  nextCursor: string | null;
} | null> {
  'use server';

  if (
    (kind !== 'RESULTS' && kind !== 'ADMIT_CARDS') ||
    typeof q !== 'string' ||
    q.length > 100 ||
    typeof cursor !== 'string' ||
    !/^[a-z0-9]{1,128}$/i.test(cursor)
  ) {
    return null;
  }
  const result = await fetchExamUpdates({
    kind,
    q,
    cursor,
    includeArchived: true,
    signal: AbortSignal.timeout(5000),
  });
  if (!result) return null;
  return {
    items: withExamUpdateStudyResources(result.items),
    nextCursor: result.nextCursor,
  };
}

async function loadExamOverviewPage(
  kind: ExamUpdateListFilter,
  cursor: string,
) {
  'use server';

  if (
    (kind !== 'RESULTS' && kind !== 'ADMIT_CARDS') ||
    typeof cursor !== 'string' ||
    !/^[a-z0-9]{1,128}$/i.test(cursor)
  )
    return null;
  const page = await fetchExamUpdates({
    kind,
    cursor,
    limit: HOME_PREVIEW_LIMIT,
    signal: AbortSignal.timeout(5000),
  });
  return page
    ? { ...page, items: withExamUpdateStudyResources(page.items) }
    : null;
}

export function ExamUpdatesPreview({
  tab,
  items,
  nextCursor = null,
  trendingResources,
  excludeResourceIds,
}: {
  tab: ExamUpdatesTab;
  items?: ExamUpdateSummary[];
  nextCursor?: string | null;
  trendingResources?: AffiliateRecommendationItem[];
  excludeResourceIds?: readonly string[];
}) {
  const titleId = `home-${tab.value}-title`;
  return (
    <section id={tab.value} aria-labelledby={titleId}>
      <header>
        <h2 id={titleId}>{tab.label}</h2>
        <Link
          href={examUpdatesTabHref(tab, '')}
          aria-label={`All ${tab.label.toLowerCase()}`}
          className="control-pill control-pill-tint"
        >
          All {tab.label.toLowerCase()} <span aria-hidden="true">→</span>
        </Link>
      </header>
      {items?.length ? (
        <ExamUpdateOverviewFeed
          key={JSON.stringify([items.map(({ id }) => id), nextCursor])}
          items={withExamUpdateStudyResources(items)}
          nextCursor={nextCursor}
          loadPage={loadExamOverviewPage.bind(null, tab.kind)}
          labelledBy={titleId}
          trendingResources={trendingResources}
          excludeResourceIds={excludeResourceIds}
        />
      ) : (
        <p className="muted">
          {items
            ? `No ${tab.label.toLowerCase()} published yet.`
            : 'Updates are temporarily unavailable.'}
        </p>
      )}
    </section>
  );
}

export function ExamUpdatesList({
  activeTab,
  q,
  page = 1,
  totalPages = MAX_EXAM_UPDATES_PAGE,
  nextCursor = null,
  items,
  unavailable,
  trendingResources,
}: {
  activeTab: ExamUpdatesTab;
  q: string;
  page?: number;
  totalPages?: number;
  nextCursor?: string | null;
  items: ExamUpdateSummary[];
  unavailable: boolean;
  trendingResources?: AffiliateRecommendationItem[];
}) {
  const enrichedItems = withExamUpdateStudyResources(items);
  const pageLimit = Math.min(totalPages, MAX_EXAM_UPDATES_PAGE);
  const initial = feedPosition(page, nextCursor, pageLimit);
  const pageType = activeTab.value === 'admit-cards' ? 'admit-card' : 'result';
  const adSlotId =
    activeTab.value === 'admit-cards' ? '4467595010' : '2033003366';
  const { communityIndex, studyResources, adPlan } = planExamUpdatesFeed(
    enrichedItems,
    trendingResources,
    pageType,
  );
  const listItems = enrichedItems.map((update, index) => (
    <ExamUpdateFeedRow
      key={update.id}
      update={update}
      pageType={pageType}
      adSlotId={adSlotId}
      showCommunityPrompt={communityIndex !== null && index === communityIndex}
      recommendation={studyResources.get(index)}
      showAd={adPlan.adIndices.has(index)}
      houseAd={adPlan.houseAdIndices.has(index)}
    />
  ));

  return (
    <div className={`${styles.page} ${styles.index}`}>
      <header className={styles.header}>
        <h1>
          <span className="desktop-label">Exam updates</span>
          <span className="mobile-label">Updates</span>
        </h1>
        <p className="muted">
          Waiting for your result or admit card? Check here, then confirm on the
          official site.
        </p>
      </header>

      <nav className={styles.tabs} aria-label="Exam update sections">
        {EXAM_UPDATE_TABS.map((tab) => (
          <Link
            key={tab.value}
            href={examUpdatesTabHref(tab, q)}
            className="control-pill"
            aria-current={tab.value === activeTab.value ? 'page' : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <form action="/exam-updates" method="get" className={styles.search}>
        <input type="hidden" name="tab" value={activeTab.value} />
        <label htmlFor="exam-updates-q" className="sr-only">
          Search exam updates
        </label>
        <input
          id="exam-updates-q"
          name="q"
          type="search"
          defaultValue={q}
          maxLength={100}
          placeholder="Exam, cycle or advert no."
        />
        <SearchSubmitButton />
      </form>

      {unavailable ? (
        <div className="notice notice-error" role="status">
          <p>Exam updates are temporarily unavailable. Please try again.</p>
        </div>
      ) : items.length === 0 ? (
        <div className="panel">
          <h2>No {activeTab.label.toLowerCase()} published yet</h2>
          <p className="muted">
            {q
              ? 'No updates match this search. Try a different exam or cycle.'
              : 'Verified updates will appear here after publication.'}
          </p>
        </div>
      ) : initial.nextCursor !== null ? (
        <ExamUpdatesLoadMore
          key={`${activeTab.value}:${page}:${q}`}
          tabValue={activeTab.value}
          q={q}
          page={page}
          totalPages={pageLimit}
          initialNextCursor={initial.nextCursor}
          initialItems={enrichedItems.map(({ id, studyResource }) => ({
            id,
            studyResource,
          }))}
          loadPage={loadMoreExamUpdates.bind(null, activeTab.kind, q)}
          listClassName={styles.list}
          pageType={pageType}
          adSlotId={adSlotId}
          trendingResources={trendingResources}
        >
          {listItems}
        </ExamUpdatesLoadMore>
      ) : (
        <>
          <ul className={styles.list}>{listItems}</ul>
          <ExamUpdatesPaginationNav
            tabValue={activeTab.value}
            q={q}
            previousPage={page > 1 ? page - 1 : null}
            nextPage={null}
          />
        </>
      )}
    </div>
  );
}

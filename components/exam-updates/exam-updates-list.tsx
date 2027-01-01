import { Fragment } from 'react';
import Link from 'next/link';
import { SearchSubmitButton } from '../jobs/search-submit-button';
import {
  fetchExamUpdates,
  type ExamUpdateListFilter,
  type ExamUpdateSummary,
} from './exam-updates-data';
import styles from './exam-updates.module.css';
import { ExamUpdateCard } from './exam-update-card';
import { ExamUpdateOverviewFeed } from '../jobs/home-overview-feed';
import { withExamUpdateStudyResources } from '../jobs/home-study-resources';
import {
  HOME_PREVIEW_LIMIT,
  homeCommunityPromptIndex,
  homeStudyResourceSlots,
} from '@/frontend/home-view';
import { CommunityPrompt } from '../community/community-prompt';
import type { AffiliateRecommendationItem } from '../papers/papers-data';
import { AffiliateRecommendationCard } from '../recommendations/affiliate-recommendation-card';
import {
  DisplayAdPlacement,
  ExamUpdatesAdPreview,
} from '../jobs/ad-placement-preview';
import { planExamUpdatesAdPreview } from '../jobs/ad-placement-preview-plan';

export interface ExamUpdatesTab {
  value: 'results' | 'admit-cards';
  label: string;
  kind: ExamUpdateListFilter;
}

export const EXAM_UPDATE_TABS: readonly ExamUpdatesTab[] = [
  { value: 'results', label: 'Results', kind: 'RESULTS' },
  { value: 'admit-cards', label: 'Admit Cards', kind: 'ADMIT_CARDS' },
];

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

export function examUpdatesTabHref(tab: ExamUpdatesTab, q: string): string {
  const params = new URLSearchParams();
  params.set('tab', tab.value);
  if (q) params.set('q', q);
  return `/exam-updates?${params.toString()}`;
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
  items,
  unavailable,
  trendingResources,
}: {
  activeTab: ExamUpdatesTab;
  q: string;
  items: ExamUpdateSummary[];
  unavailable: boolean;
  trendingResources?: AffiliateRecommendationItem[];
}) {
  const enrichedItems = withExamUpdateStudyResources(items);
  const pageType = activeTab.value === 'admit-cards' ? 'admit-card' : 'result';
  const communityIndex = homeCommunityPromptIndex(
    enrichedItems.length,
    pageType === 'result' ? 1 : 2,
  );
  const studyResources = homeStudyResourceSlots(
    enrichedItems,
    trendingResources,
  );
  const adSlotId =
    activeTab.value === 'admit-cards' ? '4467595010' : '2033003366';
  const adPlan = planExamUpdatesAdPreview(enrichedItems.length);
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
      ) : (
        <ul className={styles.list}>
          {enrichedItems.map((update, index) => {
            const recommendation = studyResources.get(index);
            return (
              <Fragment key={update.id}>
                <ExamUpdateCard
                  update={update}
                  showKindBadge={update.kind === 'CITY_DETAILS'}
                />
                {communityIndex !== null && index === communityIndex && (
                  <li data-community-card>
                    <CommunityPrompt
                      placement={`exam-updates-${pageType}-feed`}
                      variant="feed"
                    />
                  </li>
                )}
                {recommendation && (
                  <li data-study-resource>
                    <AffiliateRecommendationCard
                      recommendation={recommendation}
                      pagePath="/exam-updates"
                      pageType={pageType}
                      feed
                    />
                  </li>
                )}
                {adPlan.adIndices.has(index) && (
                  <DisplayAdPlacement
                    placement="exam-updates-feed"
                    slotId={adSlotId}
                    houseAd={adPlan.houseAdIndices.has(index)}
                  />
                )}
              </Fragment>
            );
          })}
        </ul>
      )}
      {process.env.NODE_ENV !== 'production' && adPlan.showPreFooter && (
        <ExamUpdatesAdPreview variant="bottom" />
      )}
    </div>
  );
}

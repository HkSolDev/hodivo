import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  examUpdatesListingMetadata,
  resolveExamUpdatesPage,
  type ExamUpdateListFilter,
} from '../../components/exam-updates/exam-updates-data';
import {
  ExamUpdatesList,
  parseExamUpdatesPage,
  readExamUpdatesQuery,
  readExamUpdatesTab,
} from '../../components/exam-updates/exam-updates-list';
import {
  fetchTrendingStudyJobs,
  homeTrendingStudyResources,
} from '../../components/jobs/home-study-resources';

const loadExamUpdatesListing = cache(
  async (kind: ExamUpdateListFilter, q: string, page: number) =>
    resolveExamUpdatesPage({
      kind,
      q,
      page,
      includeArchived: true,
    }),
);

export async function generateMetadata(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const searchParams = (await props.searchParams) ?? {};
  const activeTab = readExamUpdatesTab(searchParams.tab);
  const q = readExamUpdatesQuery(searchParams.q);
  const page = parseExamUpdatesPage(searchParams.page);
  if (page === null) {
    return examUpdatesListingMetadata(process.env.SITE_URL, {
      tab: activeTab.value,
      page: null,
      q,
    });
  }
  const listing = await loadExamUpdatesListing(activeTab.kind, q, page);
  return examUpdatesListingMetadata(process.env.SITE_URL, {
    tab: activeTab.value,
    page,
    q,
    listing,
  });
}

export default async function ExamUpdatesPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const searchParams = (await props.searchParams) ?? {};
  const activeTab = readExamUpdatesTab(searchParams.tab);
  const q = readExamUpdatesQuery(searchParams.q);
  const page = parseExamUpdatesPage(searchParams.page);
  if (page === null) {
    notFound();
  }

  const [listing, trendingJobs] = await Promise.all([
    loadExamUpdatesListing(activeTab.kind, q, page),
    fetchTrendingStudyJobs(),
  ]);

  if (listing.status === 'not_found') {
    notFound();
  }

  const items = listing.status === 'ok' ? listing.items : [];
  const trendingResources = homeTrendingStudyResources(trendingJobs, items);

  return (
    <ExamUpdatesList
      activeTab={activeTab}
      q={q}
      page={page}
      totalPages={
        listing.status === 'ok' ? listing.pagination?.totalPages : undefined
      }
      nextCursor={listing.status === 'ok' ? listing.nextCursor : null}
      items={items}
      unavailable={listing.status === 'unavailable'}
      trendingResources={trendingResources}
    />
  );
}

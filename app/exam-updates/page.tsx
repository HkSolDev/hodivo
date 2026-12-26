import type { Metadata } from 'next';
import {
  examUpdatesIndexMetadata,
  fetchExamUpdates,
} from '../../components/exam-updates/exam-updates-data';
import {
  ExamUpdatesList,
  readExamUpdatesQuery,
  readExamUpdatesTab,
} from '../../components/exam-updates/exam-updates-list';
import {
  fetchTrendingStudyJobs,
  homeTrendingStudyResources,
} from '../../components/jobs/home-study-resources';

export function generateMetadata(): Metadata {
  return examUpdatesIndexMetadata(process.env.SITE_URL);
}

export default async function ExamUpdatesPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const searchParams = (await props.searchParams) ?? {};
  const activeTab = readExamUpdatesTab(searchParams.tab);
  const q = readExamUpdatesQuery(searchParams.q);
  const [result, trendingJobs] = await Promise.all([
    fetchExamUpdates({ kind: activeTab.kind, q }),
    fetchTrendingStudyJobs(),
  ]);
  const items = result?.items ?? [];
  const trendingResources = homeTrendingStudyResources(trendingJobs, items);

  return (
    <ExamUpdatesList
      activeTab={activeTab}
      q={q}
      items={items}
      unavailable={!result}
      trendingResources={trendingResources}
    />
  );
}

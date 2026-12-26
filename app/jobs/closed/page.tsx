import type { Metadata } from 'next';
import { CommunityPrompt } from '@/components/community/community-prompt';
import {
  JobsArchiveView,
  jobsArchiveMetadata,
  parseArchivePageParam,
} from '@/components/jobs/jobs-archive-view';

export async function generateMetadata(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const page = parseArchivePageParam((await props.searchParams) ?? {});
  return jobsArchiveMetadata('closed', page, process.env.SITE_URL);
}

export default async function ClosedJobsArchivePage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const page = parseArchivePageParam((await props.searchParams) ?? {});
  return (
    <>
      <JobsArchiveView status="closed" page={page} />
      <div className="page-width" style={{ marginTop: '1.5rem' }}>
        <CommunityPrompt placement="jobs-closed" />
      </div>
    </>
  );
}

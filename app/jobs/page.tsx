import type { Metadata } from 'next';
import {
  jobsArchiveMetadata,
  parseArchivePageParam,
} from '@/components/jobs/jobs-archive-view';
import HomePage from '../page';

export async function generateMetadata(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const page = parseArchivePageParam((await props.searchParams) ?? {});
  return jobsArchiveMetadata('open', page, process.env.SITE_URL);
}

export default async function JobsDirectoryPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <HomePage searchParams={props.searchParams} />;
}
